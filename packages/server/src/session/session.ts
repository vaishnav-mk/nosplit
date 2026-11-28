import { ERR, message, parse, type Message } from "@nosplit/protocol";

import { trackModeration } from "../commands/moderation.ts";
import { log } from "../shared/log.ts";
import type { Transport } from "../transport/types.ts";
import type { NetworkEvent } from "../wire/events.ts";
import { admit, tooLong } from "./admit.ts";
import type { Context, ServerInfo, StandardReply } from "./context.ts";
import { Dedupe } from "./dedupe.ts";
import { FLOOD_REASON, FloodBucket } from "./flood.ts";
import { keepalive, TICK_MS, TIMEOUT_REASON } from "./keepalive.ts";
import { oddCommand, Outbox } from "./labels.ts";
import type { Connector, EventFrame } from "./link.ts";
import { renderEvent } from "./render.ts";
import type { ClientView } from "./renderers.ts";
import { awayOnJoin } from "./renderers/away.ts";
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
export class Session implements Context {
  readonly state: SessionState;
  readonly server: ServerInfo;
  readonly #transport: Transport;
  readonly request: Context["request"];
  readonly #uplink: Uplink;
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
    this.#uplink = new Uplink(deps.connect, this.state, (frame) => this.#onEvent(frame));
    this.request = this.#uplink.request.bind(this.#uplink);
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

        await this.#dispatch(line);
        this.#outbox.end(this.view);

        if (this.state.step === "closing") break;
      }
    } finally {
      clearInterval(timer);
    }

    await this.quit(this.#transport.closeReason ?? "Connection closed");
  }

  async #dispatch(line: string): Promise<void> {
    // accounts: a KILL quits from #onEvent; lines already queued behind it get no replies.
    if (this.state.step === "closing") return;

    if (tooLong(line)) {
      this.numeric(ERR.INPUTTOOLONG, "Input line was too long");

      return;
    }

    // NUL can't be relayed in a line; drop the line rather than let it reach other clients.
    const parsed = line.includes("\0") ? null : (parse(line) ?? oddCommand(line));

    if (parsed === null) return;

    this.#outbox.begin(this.view, parsed.tags);

    const command = admit(this, line, parsed);

    if (command === null) return;

    try {
      await command.handle(this, parsed);
    } catch (error) {
      log("command_failed", { sid: this.state.sid, command: parsed.command, error: String(error) });
    }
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

  #onEvent(frame: EventFrame): void {
    if (frame.channel !== null) this.state.seen(frame.channel, frame.seq);

    if (frame.event.kind === "part" && frame.event.sid === this.state.sid) this.state.leave(frame.event.channel);

    trackModeration(this.state, frame.event);

    // accounts: WALLOPS reach every session; only +w ones show it. A KILL ends this session after it shows.
    if (frame.event.kind === "wallops" && !this.state.modes.includes("w")) return;

    this.deliver(frame.event, frame.channel === null);

    if (frame.event.kind === "kill") void this.quit(`Killed (${frame.event.from.nick} (${frame.event.reason}))`);

    const away = awayOnJoin(frame.event);

    if (away !== null) this.deliver(away);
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

  async quit(reason: string): Promise<void> {
    if (this.state.step === "closing") return;

    const user = this.state.registered ? this.state.user : null;

    this.state.step = "closing";
    log("quit", { sid: this.state.sid, nick: this.state.nick, reason });

    // Echo the QUIT and tell the channels before closing, so peers see it before the socket drops.
    if (user !== null) this.deliver({ kind: "quit", id: `quit:${this.state.sid}`, at: Date.now(), sid: this.state.sid, from: user, reason });

    await this.#uplink.quit(reason);
    this.send(message("ERROR", [`Closing Link: ${this.state.host} (${reason})`]));
    this.#transport.close(reason);
  }
}
