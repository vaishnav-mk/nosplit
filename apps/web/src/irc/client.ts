import { format, formatCtcp, message, parse, parseCtcp, parseSource, splitText, type Message } from "@nosplit/protocol";
import { capStep, initialCaps } from "./caps.ts";
import { runInput, type Effect } from "./commands.ts";
import { Connection, type SocketFactory } from "./connection.ts";
import { handle } from "./handle.ts";
import { activeWindow, addActive, addTo, closeWindow, ensureWindow, findWindow, idOf, initialState, isChannel, sameNick, setActive, STATUS_ID, updateWindow } from "./state.ts";
import { Store } from "./store.ts";
import type { ClientState, LineData } from "./types.ts";

export interface ClientOptions {
  readonly url: string;
  readonly nick: string;
  readonly realname: string;
}

const line = (command: string, ...params: string[]) => format(message(command, params));


/** The IRC client: one connection, its CAP negotiation, and the window store. */
export class IrcClient {
  readonly store: Store<ClientState>;
  #caps = initialCaps;
  #rejoin: string[] = [];
  readonly #conn: Connection;

  constructor(
    private readonly options: ClientOptions,
    open: SocketFactory = (url) => new WebSocket(url, ["text.ircv3.net"]),
  ) {
    this.store = new Store(initialState(options.nick));
    this.#conn = new Connection(
      options.url,
      { onOpen: this.#onOpen, onLine: this.#onLine, onClose: this.#onClose },
      open,
    );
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

  #apply(effect: Effect): void {
    const state = this.store.get();
    const now = Date.now();

    switch (effect.kind) {
      case "send":
        if (!this.#conn.send(effect.line)) this.store.set(addActive(state, { kind: "error", text: "Not connected" }, now));

        return;
      case "say":
        return this.#say(effect.target, effect.text, effect.action);
      case "open": {
        const [next, id] = ensureWindow(state, effect.name);

        return this.store.set(setActive(next, id));
      }

      case "close":
        return this.store.set(closeWindow(state, state.active));
      case "clear":
        return this.store.set(updateWindow(state, state.active, (w) => ({ ...w, lines: [] })));
      case "window": {
        const byNumber = state.windows[Number(effect.target) - 1];
        const target = byNumber ?? findWindow(state, idOf(state, effect.target));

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
    const echoed = this.#caps.enabled.has("echo-message");

    for (const chunk of splitText(text, 400)) {
      const body = action ? formatCtcp({ command: "ACTION", text: chunk }) : chunk;

      if (!this.#conn.send(line("PRIVMSG", target, body))) {
        this.store.set(addActive(this.store.get(), { kind: "error", text: "Not connected" }, Date.now()));

        return;
      }

      if (echoed) continue;
      const state = this.store.get();
      const prefix = isChannel(state, target) ? (findWindow(state, idOf(state, target))?.members.get(idOf(state, state.nick))?.prefixes.charAt(0) ?? "") : "";
      const data: LineData = { kind: action ? "action" : "message", nick: state.nick, prefix, text: chunk, self: true, highlight: false };
      this.store.set(addTo(state, target, data, Date.now()));
    }
  }

  readonly #onOpen = (): void => {
    const { nick, realname } = this.options;
    this.#caps = initialCaps;
    this.store.set({ ...this.store.get(), status: "registering", nick, caps: new Set() });

    for (const out of ["CAP LS 302", line("NICK", nick), line("USER", "web", "0", "*", realname)]) this.#conn.send(out);
  };

  readonly #onClose = (reason: string, retryIn: number | null): void => {
    const state = this.store.get();
    const text = retryIn === null ? `Disconnected: ${reason}` : `Disconnected: ${reason}. Reconnecting in ${Math.ceil(retryIn / 1000)} s`;

    if (state.status === "connected") this.#rejoin = state.windows.filter((w) => w.joined).map((w) => w.name);

    const windows = state.windows.map((w) => (w.kind === "channel" ? { ...w, joined: false, members: new Map() } : w));
    this.store.set(addTo({ ...state, windows, status: retryIn === null ? "closed" : "reconnecting" }, "", { kind: "error", text }, Date.now()));
  };

  readonly #onLine = (raw: string): void => {
    const msg = parse(raw);

    if (!msg) return;
    const state = this.store.get();

    if (msg.command === "PING") this.#conn.send(line("PONG", ...msg.params));
    else if (msg.command === "CAP") this.#cap(msg);
    else if (msg.command === "433" && state.status !== "connected") this.#conn.send(line("NICK", `${(msg.params[1] ?? state.nick).slice(0, 28)}_`));
    else if (msg.command === "PRIVMSG") this.#ctcp(msg);
    else if (msg.command === "JOIN" && sameNick(state, parseSource(msg.source ?? "")?.nick ?? "", state.nick)) this.#conn.send(line("MODE", msg.params[0] ?? ""));

    this.store.set(handle(this.store.get(), msg, Date.now()));

    if (msg.command === "001") this.#registered();
  };

  #cap(msg: Message): void {
    const step = capStep(this.#caps, msg);
    this.#caps = step.state;

    for (const out of step.send) this.#conn.send(out);
    this.store.set({ ...this.store.get(), caps: step.state.enabled });
  }

  #registered(): void {
    this.#conn.resetBackoff();
    const channels = this.#rejoin;
    this.#rejoin = [];

    if (channels.length > 0) this.#conn.send(line("JOIN", channels.join(",")));
    this.store.set({ ...this.store.get(), status: "connected" });

    if (channels.length === 0 && this.store.get().active === STATUS_ID) {
      this.store.set(addTo(this.store.get(), "", { kind: "info", text: "Connected. Type /join #channel to join a channel, or /help." }, Date.now()));
    }
  }

  #ctcp(msg: Message): void {
    const ctcp = parseCtcp(msg.params[1] ?? "");
    const from = parseSource(msg.source ?? "")?.nick;

    if (!ctcp || !from || isChannel(this.store.get(), msg.params[0] ?? "")) return;

    const replies = new Map([
      ["VERSION", "nosplit web"],
      ["PING", ctcp.text],
      ["TIME", new Date().toUTCString()],
      ["CLIENTINFO", "ACTION CLIENTINFO PING TIME VERSION"],
    ]);

    const reply = replies.get(ctcp.command);

    if (reply !== undefined) this.#conn.send(line("NOTICE", from, formatCtcp({ command: ctcp.command, text: reply })));
  }
}
