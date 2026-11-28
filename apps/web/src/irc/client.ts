import { format, formatCtcp, message, parse, parseSource, splitText, type Message } from "@nosplit/protocol";
import { capStep, endNegotiation, initialCaps } from "./caps.ts";
import { runInput, type Effect } from "./commands.ts";
import { Connection, type SocketFactory } from "./connection.ts";
import { handle } from "./handle.ts";
import { applyHistory, beforeRequest, latestRequest, setHistory } from "./history.ts";
import { prefixOf } from "./messages.ts";
import { Requests } from "./requests.ts";
import { autoReplies } from "./replies.ts";
import type { SaslCredentials } from "./sasl.ts";
import { activeWindow, addActive, addTo, closeWindow, disconnected, ensureWindow, findWindow, idOf, initialState, sameNick, setActive, updateWindow } from "./state.ts";
import { Store } from "./store.ts";
import type { ClientState, LineData } from "./types.ts";

export interface ClientOptions {
  readonly url: string;
  readonly nick: string;
  readonly realname: string;
  readonly sasl: SaslCredentials | null;
}

const line = (command: string, ...params: string[]) => format(message(command, params));
const SASL_DONE = new Set(["902", "903", "904", "905", "906", "907"]);

/** The IRC client: one connection, its CAP negotiation, and the window store. */
export class IrcClient {
  readonly store: Store<ClientState>;
  #caps = initialCaps;
  #rejoin: string[] = [];
  readonly #conn: Connection;
  readonly #requests: Requests;

  constructor(private readonly options: ClientOptions, open: SocketFactory = (url) => new WebSocket(url, ["text.ircv3.net"])) {
    this.store = new Store(initialState(options.nick));
    this.#conn = new Connection(options.url, { onOpen: this.#onOpen, onLine: this.#onLine, onClose: this.#onClose }, open);
    this.#requests = new Requests(this.#conn, () => this.#caps.enabled.has("labeled-response"));
  }

  start(): void {
    this.store.set(addTo(this.store.get(), "", { kind: "info", text: `Connecting to ${this.options.url}` }, Date.now()));
    this.#conn.start();
  }

  stop(reason = "Leaving"): void {
    this.#conn.send(line("QUIT", reason));
    this.#conn.stop();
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

  /** Asks for the page of history before the oldest line in a window, once at a time. */
  loadOlder(id: string): void {
    if (findWindow(this.store.get(), id)?.history === "idle") this.#fetch(beforeRequest(this.store.get(), id), id);
  }

  /** Sends a chathistory request, quietly, unless one is already in flight for the window. */
  #fetch(request: string | null, id: string): void {
    if (!request || !this.#caps.enabled.has("draft/chathistory") || findWindow(this.store.get(), id)?.history === "loading") return;

    if (this.#requests.send(request, { window: id, quiet: true })) this.store.set(setHistory(this.store.get(), id, "loading"));
  }

  #apply(effect: Effect): void {
    const state = this.store.get();
    const now = Date.now();

    switch (effect.kind) {
      case "send":
        if (!this.#requests.send(effect.line, { window: state.active, quiet: false })) this.store.set(addActive(state, { kind: "error", text: "Not connected" }, now));

        return;
      case "say":
        return this.#say(effect.target, effect.text, effect.action);
      case "open": {
        const [next, id] = ensureWindow(state, effect.name);
        this.store.set(setActive(next, id));

        return next === state ? undefined : this.#fetch(latestRequest(effect.name), id);
      }

      case "close":
        return this.store.set(closeWindow(state, state.active));
      case "clear":
        return this.store.set(updateWindow(state, state.active, (w) => ({ ...w, lines: [] })));
      case "window": {
        const target = state.windows[Number(effect.target) - 1] ?? findWindow(state, idOf(state, effect.target));

        return this.store.set(target ? setActive(state, target.id) : addActive(state, { kind: "error", text: `No window ${effect.target}` }, now));
      }

      case "quit":
        return this.stop(effect.reason);
      case "error":
      case "info":
        return this.store.set(addActive(state, { kind: effect.kind, text: effect.text }, now));
    }
  }

  #say(target: string, text: string, action: boolean): void {
    for (const chunk of splitText(text, 400)) {
      if (!this.#conn.send(line("PRIVMSG", target, action ? formatCtcp({ command: "ACTION", text: chunk }) : chunk))) {
        this.store.set(addActive(this.store.get(), { kind: "error", text: "Not connected" }, Date.now()));

        return;
      }

      if (this.#caps.enabled.has("echo-message")) continue;
      const state = this.store.get();
      const data: LineData = { kind: action ? "action" : "message", nick: state.nick, prefix: prefixOf(state, target, state.nick), text: chunk, self: true, highlight: false, msgid: "" };
      this.store.set(addTo(state, target, data, Date.now()));
    }
  }

  readonly #onOpen = (): void => {
    const { nick, realname, sasl } = this.options;
    this.#caps = { ...initialCaps, sasl: sasl !== null };
    this.#requests.reset();
    this.store.set({ ...this.store.get(), status: "registering", nick, caps: new Set() });

    for (const out of ["CAP LS 302", line("NICK", nick), line("USER", "web", "0", "*", realname)]) this.#conn.send(out);
  };

  readonly #onClose = (reason: string, retryIn: number | null): void => {
    const state = this.store.get();
    const text = retryIn === null ? `Disconnected: ${reason}` : `Disconnected: ${reason}. Reconnecting in ${Math.ceil(retryIn / 1000)} s`;

    if (state.status === "connected") this.#rejoin = state.windows.filter((w) => w.joined).map((w) => w.name);
    this.store.set(disconnected(state, retryIn === null ? "closed" : "reconnecting", text, Date.now()));
  };

  readonly #onLine = (raw: string): void => {
    const msg = parse(raw);

    if (!msg) return;
    const route = this.#requests.route(msg);

    if (route.kind === "drop") return;

    if (route.kind === "history") return this.store.set(applyHistory(this.store.get(), route.target, route.msgs, Date.now()));

    if (route.kind === "failed") return this.store.set(setHistory(this.store.get(), route.window, "done"));
    this.#react(msg);
    this.#fold(msg, route.window);
    this.#after(msg);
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

  /** Folds a server line into state; a labeled reply's "active window" output goes to the window that asked. */
  #fold(msg: Message, window: string | undefined): void {
    const state = this.store.get();
    const routed = window !== undefined && window !== state.active && findWindow(state, window) !== undefined;
    const next = handle(routed ? { ...state, active: window } : state, msg, Date.now());

    this.store.set(routed && next.active === window ? { ...next, active: state.active } : next);
  }

  /** Follow-ups: rejoin after 001; after our JOIN, irssi's MODE query and the channel's recent history. */
  #after(msg: Message): void {
    const state = this.store.get();
    const channel = msg.params[0] ?? "";

    if (msg.command === "001") {
      this.#conn.resetBackoff();

      if (this.#rejoin.length > 0) this.#conn.send(line("JOIN", this.#rejoin.join(",")));
      this.#rejoin = [];
      this.store.set({ ...state, status: "connected" });
    } else if (msg.command === "JOIN" && sameNick(state, parseSource(msg.source ?? "")?.nick ?? "", state.nick)) {
      this.#requests.queryModes(line("MODE", channel), idOf(state, channel));
      this.#fetch(latestRequest(channel), idOf(state, channel));
    }
  }
}
