import { message, type Message } from "@nosplit/protocol";
import { match } from "ts-pattern";

import { log } from "../../shared/log.ts";
import type { Transport } from "../../transport/types.ts";
import { EventKind, type NetworkEvent } from "../../wire/events.ts";
import { FLOOD_REASON, FloodBucket } from "../input/flood.ts";
import { keepalive, Keepalive, TICK_MS, TIMEOUT_REASON } from "../input/keepalive.ts";
import { Dedupe } from "../output/dedupe.ts";
import { Outbox } from "../output/labels.ts";
import { renderEvent } from "../output/render.ts";
import type { ClientView } from "../output/renderers.ts";
import { welcome } from "../registration/welcome.ts";
import type { Connector } from "../uplink/link.ts";
import { Uplink } from "../uplink/uplink.ts";
import type { Context, ServerInfo, StandardReply } from "./context.ts";
import { dispatch } from "./dispatch.ts";
import { onEvent } from "./events.ts";
import { leave, type Exits } from "./quit.ts";
import { SessionState, Step } from "./state.ts";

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
    this.state.secure = transport.secure;

    const uplink = new Uplink(deps.connect, this.state, (frame) => {
      try {
        onEvent(this, frame);
      } catch (error) {
        // One event this session couldn't take (a broken invariant) must not take the relay link down with it.
        log("event_failed", { sid: deps.sid, kind: frame.event.kind, error: String(error) });
      }
    });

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

        if (this.state.step === Step.Closing) break;
      }
    } finally {
      clearInterval(timer);
    }

    await this.quit(this.#transport.closeReason ?? "Connection closed");
  }

  #tick(): void {
    const state = keepalive(Date.now() - this.#lastActive, this.#pinged);

    match(state)
      .with(Keepalive.Ping, () => {
        this.#pinged = true;
        this.#outbox.send(message("PING", [this.server.name]), false);
      })
      .with(Keepalive.Timeout, () => void this.quit(TIMEOUT_REASON))
      .with(Keepalive.Idle, () => undefined)
      .exhaustive();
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
    const dm = received && event.kind === EventKind.Message;

    if (!dm && !this.#dedupe.first(event.id)) return;

    const rendered = renderEvent(this.view, event, received);

    // Replies to the command in flight (labeled-response) are the events this session caused.
    if (rendered !== null) this.#outbox.send(rendered, event.sid === this.state.sid && !dm);
  }

  async register(): Promise<void> {
    if (!this.state.canRegister) return;

    // The welcome's `registered` request gives the nick owner the ident and realname USER filled in.
    this.state.step = Step.Registered;
    log("registered", { sid: this.state.sid, nick: this.state.nick });
    await welcome(this);
  }

  quit(reason: string): Promise<void> {
    return leave(this, this.#exits, reason);
  }
}
