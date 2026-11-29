import { format, formatCtcp, message, parse, parseSource, splitText, type Message } from "@nosplit/protocol";
import { match, P } from "ts-pattern";
import { handleFor } from "../handlers/handle.ts";
import { applyHistory, beforeRequest, latestRequest, setHistory } from "../handlers/history.ts";
import { prefixOf } from "../handlers/messages.ts";
import { EffectKind, runInput, type Effect } from "../input/commands.ts";
import { Cap, capStep, endNegotiation, initialCaps } from "../negotiation/caps.ts";
import { autoReplies } from "../negotiation/replies.ts";
import type { SaslCredentials } from "../negotiation/sasl.ts";
import { activeWindow, addActive, addTo, closeWindow, disconnected, ensureWindow, findWindow, idOf, initialState, sameNick, setActive, updateWindow } from "../state/state.ts";
import { HistoryStatus, LineKind, Status, type ClientState, type LineData } from "../state/types.ts";
import { connectLines } from "./connect.ts";
import { Connection, type SocketFactory } from "./connection.ts";
import { Requests, RouteKind } from "./requests.ts";
import { rejoinOrder, restoreWindows, type Restore } from "./restore.ts";
import { Store } from "./store.ts";

export interface ClientOptions {
  readonly url: string;
  readonly nick: string;
  readonly realname: string;
  readonly sasl: SaslCredentials | null;
  readonly restore?: Restore | undefined;
  /** Read on every connect: channels to join and nicks to MONITOR. */
  readonly favourites?: () => readonly string[];
  readonly buddies?: () => readonly string[];
}

export const line = (command: string, ...params: string[]) => format(message(command, params));
const SASL_DONE = new Set(["902", "903", "904", "905", "906", "907"]);

/** The IRC client: one connection, its CAP negotiation, and the window store. */
export class IrcClient {
  readonly store: Store<ClientState>;
  #caps = initialCaps;
  #rejoin: string[];
  readonly #conn: Connection;
  readonly #requests: Requests;

  constructor(readonly options: ClientOptions, open: SocketFactory = (url) => new WebSocket(url, ["text.ircv3.net"])) {
    this.store = new Store(restoreWindows(initialState(options.nick), options.restore));
    this.#rejoin = rejoinOrder(options.restore);
    this.#conn = new Connection(options.url, { onOpen: this.#onOpen, onLine: this.#onLine, onClose: this.#onClose }, open);
    this.#requests = new Requests(this.#conn, () => this.#caps.enabled.has(Cap.LabeledResponse));
  }

  start(): void {
    this.store.set(addTo(this.store.get(), "", { kind: LineKind.Info, text: `Connecting to ${this.options.url}` }, Date.now()));
    this.#conn.start();
  }

  stop(reason = "Leaving"): void {
    this.#conn.send(line("QUIT", reason));
    this.#conn.stop();
  }

  /** A broken invariant: logged, and said in the status window instead of leaving a blank screen. */
  report(error: Error): void {
    console.error(error);
    this.store.set(addTo(this.store.get(), "", { kind: LineKind.Error, text: `Internal error: ${error.message}` }, Date.now()));
  }

  activate(id: string): void {
    this.store.set(setActive(this.store.get(), id));
  }

  submit(text: string): void {
    for (const input of text.split(/\r?\n/)) {
      const effects = runInput(input, { window: activeWindow(this.store.get()), chantypes: this.store.get().server.chantypes });

      for (const effect of effects) this.#apply(effect);
    }
  }

  /** Sends a raw line on behalf of the user; its replies land in the active window. */
  send(out: string): void {
    if (!this.#requests.send(out, { window: this.store.get().active, quiet: false })) this.store.set(addActive(this.store.get(), { kind: LineKind.Error, text: "Not connected" }, Date.now()));
  }

  /** Asks for the page of history before the oldest line in a window, once at a time. */
  loadOlder(id: string): void {
    if (findWindow(this.store.get(), id)?.history === HistoryStatus.Idle) this.#fetch(beforeRequest(this.store.get(), id), id);
  }

  /** Sends a chathistory request, quietly, unless one is already in flight for the window. */
  #fetch(request: string | null, id: string): void {
    if (!request || !this.#caps.enabled.has(Cap.Chathistory) || findWindow(this.store.get(), id)?.history === HistoryStatus.Loading) return;

    if (this.#requests.send(request, { window: id, quiet: true })) this.store.set(setHistory(this.store.get(), id, HistoryStatus.Loading));
  }

  #apply(effect: Effect): void {
    const state = this.store.get();
    const now = Date.now();

    match(effect)
      .with({ kind: EffectKind.Send }, (e) => this.send(e.line))
      .with({ kind: EffectKind.Say }, (e) => this.#say(e.target, e.text, e.action))
      .with({ kind: EffectKind.Open }, (e) => {
        const [next, id] = ensureWindow(state, e.name);
        this.store.set(setActive(next, id));

        if (next !== state) this.#fetch(latestRequest(e.name), id);
      })
      .with({ kind: EffectKind.Close }, () => this.store.set(closeWindow(state, state.active)))
      .with({ kind: EffectKind.Clear }, () => this.store.set(updateWindow(state, state.active, (w) => ({ ...w, lines: [] }))))
      .with({ kind: EffectKind.Window }, (e) => {
        const target = state.windows[Number(e.target) - 1] ?? findWindow(state, idOf(state, e.target));
        this.store.set(target ? setActive(state, target.id) : addActive(state, { kind: LineKind.Error, text: `No window ${e.target}` }, now));
      })
      .with({ kind: EffectKind.Quit }, (e) => this.stop(e.reason))
      .with({ kind: P.union(EffectKind.Error, EffectKind.Info) }, (e) => this.store.set(addActive(state, { kind: e.kind, text: e.text }, now)))
      .exhaustive();
  }

  #say(target: string, text: string, action: boolean): void {
    for (const chunk of splitText(text, 400)) {
      if (!this.#conn.send(line("PRIVMSG", target, action ? formatCtcp({ command: "ACTION", text: chunk }) : chunk))) {
        this.store.set(addActive(this.store.get(), { kind: LineKind.Error, text: "Not connected" }, Date.now()));

        return;
      }

      if (this.#caps.enabled.has(Cap.EchoMessage)) continue;
      const state = this.store.get();
      const data: LineData = { kind: action ? LineKind.Action : LineKind.Message, nick: state.nick, prefix: prefixOf(state, target, state.nick), text: chunk, self: true, highlight: false, msgid: "" };
      this.store.set(addTo(state, target, data, Date.now()));
    }
  }

  readonly #onOpen = (): void => {
    const { nick, realname, sasl } = this.options;
    this.#caps = { ...initialCaps, sasl: sasl !== null };
    this.#requests.reset();
    this.store.set({ ...this.store.get(), status: Status.Registering, nick, caps: new Set() });

    for (const out of ["CAP LS 302", line("NICK", nick), line("USER", "web", "0", "*", realname)]) this.#conn.send(out);
  };

  readonly #onClose = (reason: string, retryIn: number | null): void => {
    const state = this.store.get();
    const text = retryIn === null ? `Disconnected: ${reason}` : `Disconnected: ${reason}. Reconnecting in ${Math.ceil(retryIn / 1000)} s`;

    if (state.status === Status.Connected) this.#rejoin = state.windows.filter((w) => w.joined).map((w) => w.name);
    this.store.set(disconnected(state, retryIn === null ? Status.Closed : Status.Reconnecting, text, Date.now()));
  };

  readonly #onLine = (raw: string): void => {
    const msg = parse(raw);

    if (!msg) return;

    match(this.#requests.route(msg))
      .with({ kind: RouteKind.Drop }, () => undefined)
      .with({ kind: RouteKind.History }, (r) => this.store.set(applyHistory(this.store.get(), r.target, r.msgs, Date.now())))
      .with({ kind: RouteKind.Failed }, (r) => this.store.set(setHistory(this.store.get(), r.window, HistoryStatus.Done)))
      .with({ kind: RouteKind.Line }, (r) => {
        this.#react(msg);
        this.store.set(handleFor(this.store.get(), msg, r.window, Date.now()));
        this.#after(msg);
      })
      .exhaustive();
  };

  /** CAP and SASL steps, then the automatic replies. */
  #react(msg: Message): void {
    const state = this.store.get();

    if (msg.command === "CAP" || SASL_DONE.has(msg.command)) {
      const step = msg.command === "CAP" ? capStep(this.#caps, msg) : endNegotiation(this.#caps);
      this.#caps = step.state;
      this.store.set({ ...state, caps: step.state.enabled });

      for (const out of step.send) this.#conn.send(out);

      return;
    }

    for (const out of autoReplies(state, msg, this.options.sasl)) this.#conn.send(out);
  }

  /** Follow-ups: rejoin, favourites and MONITOR after 001; after our JOIN, irssi's MODE query and the channel's recent history. */
  #after(msg: Message): void {
    const state = this.store.get();
    const channel = msg.params[0] ?? "";

    if (msg.command === "001") {
      this.#conn.resetBackoff();

      const { favourites, buddies } = this.options;

      for (const out of connectLines({ rejoin: this.#rejoin, favourites: favourites?.() ?? [], buddies: buddies?.() ?? [], casemapping: state.server.casemapping })) this.#conn.send(out);
      this.#rejoin = [];
      this.store.set({ ...state, status: Status.Connected });
    } else if (msg.command === "JOIN" && sameNick(state, parseSource(msg.source ?? "")?.nick ?? "", state.nick)) {
      this.#requests.queryModes(line("MODE", channel), idOf(state, channel));
      this.#fetch(latestRequest(channel), idOf(state, channel));
    }
  }
}
