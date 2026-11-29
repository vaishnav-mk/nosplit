import { message, type Message } from "@nosplit/protocol";

import { log } from "../shared/log.ts";
import type { Transport } from "../transport/types.ts";
import type { NetworkEvent } from "../wire/events.ts";
import type { Context, ServerInfo, StandardReply } from "./context.ts";
import { Dedupe } from "./dedupe.ts";
import { dispatch } from "./dispatch.ts";
import { onEvent } from "./events.ts";
import { FLOOD_REASON, FloodBucket } from "./flood.ts";
import { keepalive, TICK_MS, TIMEOUT_REASON } from "./keepalive.ts";
import { Outbox } from "./labels.ts";
import type { Connector } from "./link.ts";
import { leave, type Exits } from "./quit.ts";
import { renderEvent } from "./render.ts";
import type { ClientView } from "./renderers.ts";
import { SessionState } from "./state.ts";
import { Uplink } from "./uplink.ts";
import { welcome } from "./welcome.ts";

export interface SessionDeps {
  readonly sid: string;
  readonly host: string;
  readonly server: ServerInfo;
  readonly connect: Connector;
}

// One per connection: reads lines, dispatches commands, renders events. Knows nothing of TCP vs wss.
// The parts live next door: dispatch.ts (a line), events.ts (a relay event), quit.ts (leaving).
export class Session implements Context {
  readonly state: SessionState;
  readonly server: ServerInfo;
  readonly #transport: Transport;
  readonly request: Context["request"];
  readonly #exits: Exits;
  readonly #dedupe = new Dedupe();
  readonly #outbox: Outbox;
  #lastActive = Date.now();
  readonly #flood = new FloodBucket(this.#lastActive);
  #pinged = false;

  constructor(transport: Transport, deps: SessionDeps) {
    this.#transport = transport;
    this.server = deps.server;
    this.state = new SessionState(deps.sid, deps.host);
    this.#outbox = new Outbox(transport, deps.sid);
    // wss is TLS to the edge; TLS on 6697 sets this once that transport exists.
    this.state.secure = transport.kind === "ws";

    const uplink = new Uplink(deps.connect, this.state, (frame) => onEvent(this, frame));

    this.#exits = { uplink, transport };
    this.request = uplink.request.bind(uplink);
  }

  get view(): ClientView {
    return { sid: this.state.sid, nick: this.state.target, caps: this.state.caps, server: this.server.name };
  }

  async run(): Promise<void> {
    const timer = setInterval(() => this.#tick(), TICK_MS);

    try {
      for await (const line of this.#transport.lines()) {
        this.#lastActive = Date.now();
        this.#pinged = false;

        if (!this.#flood.take(this.#lastActive)) {
          await this.quit(FLOOD_REASON);
          break;
        }

        await dispatch(this, this.#outbox, line);
        this.#outbox.end(this.view);

        if (this.state.step === "closing") break;
      }
    } finally {
      clearInterval(timer);
    }

    await this.quit(this.#transport.closeReason ?? "Connection closed");
  }

  #tick(): void {
    const state = keepalive(Date.now() - this.#lastActive, this.#pinged);

    if (state === "ping") {
      this.#pinged = true;
      this.#outbox.send(message("PING", [this.server.name]), false);
    }

    if (state === "timeout") void this.quit(TIMEOUT_REASON);
  }

  numeric(code: string, ...params: readonly string[]): void {
    this.send(message(code, [this.state.target, ...params], this.server.name));
  }

  send(line: Message): void {
    this.#outbox.send(line, true);
  }

  standard(type: StandardReply, command: string, code: string, ...params: readonly string[]): void {
    this.send(message(type, [command, code, ...params], this.server.name));
  }

  // received: the relay handed us this event as a DM recipient (channel-less frame).
  deliver(event: NetworkEvent, received = false): void {
    // A self-DM arrives twice, as recipient here and as the sender's echo; only the echo is deduped.
    const dm = received && event.kind === "message";

    if (!dm && !this.#dedupe.first(event.id)) return;

    const rendered = renderEvent(this.view, event, received);

    // Replies to the command in flight (labeled-response) are the events this session caused.
    if (rendered !== null) this.#outbox.send(rendered, event.sid === this.state.sid && !dm);
  }

  async register(): Promise<void> {
    const user = this.state.user;

    if (!this.state.canRegister || user === null) return;

    // Refresh the nick owner's record now that USER filled in the ident and realname.
    await this.request("nick", { id: this.state.nextId("nick"), user, old: null });
    this.state.step = "registered";
    log("registered", { sid: this.state.sid, nick: user.nick });
    await welcome(this);
  }

  quit(reason: string): Promise<void> {
    return leave(this, this.#exits, reason);
  }
}
