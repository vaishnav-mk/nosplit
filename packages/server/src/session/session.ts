import { ERR, format, message, parse, type Message } from "@nosplit/protocol";

import { COMMANDS } from "../commands/registry.ts";
import { log } from "../shared/log.ts";
import { isTooLong } from "../transport/lines.ts";
import type { Transport } from "../transport/types.ts";
import type { NetworkEvent } from "../wire/events.ts";
import type { Context, ServerInfo } from "./context.ts";
import { Dedupe } from "./dedupe.ts";
import { keepalive, TICK_MS, TIMEOUT_REASON } from "./keepalive.ts";
import type { Connector, EventFrame } from "./link.ts";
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
export class Session implements Context {
  readonly state: SessionState;
  readonly server: ServerInfo;
  readonly #transport: Transport;
  readonly request: Context["request"];
  readonly #uplink: Uplink;
  readonly #dedupe = new Dedupe();
  #lastActive = Date.now();
  #pinged = false;

  constructor(transport: Transport, deps: SessionDeps) {
    this.#transport = transport;
    this.server = deps.server;
    this.state = new SessionState(deps.sid, deps.host);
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
        await this.#dispatch(line);

        if (this.state.step === "closing") break;
      }
    } finally {
      clearInterval(timer);
    }

    await this.quit(this.#transport.closeReason ?? "Connection closed");
  }

  async #dispatch(line: string): Promise<void> {
    if (isTooLong(line)) {
      this.numeric(ERR.INPUTTOOLONG, "Input line was too long");

      return;
    }

    // NUL can't be relayed in a line; drop the line rather than let it reach other clients.
    const parsed = line.includes("\0") ? null : parse(line);

    if (parsed === null) return;

    const command = COMMANDS.get(parsed.command);

    if (command === undefined) {
      if (this.state.registered) this.numeric(ERR.UNKNOWNCOMMAND, parsed.command, "Unknown command");
      else this.numeric(ERR.NOTREGISTERED, "You have not registered");

      return;
    }

    if (command.registered && !this.state.registered) {
      this.numeric(ERR.NOTREGISTERED, "You have not registered");

      return;
    }

    if (parsed.params.length < command.min) {
      this.numeric(ERR.NEEDMOREPARAMS, parsed.command, "Not enough parameters");

      return;
    }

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
      this.send(message("PING", [this.server.name]));
    }

    if (state === "timeout") void this.quit(TIMEOUT_REASON);
  }

  numeric(code: string, ...params: readonly string[]): void {
    this.send(message(code, [this.state.target, ...params], this.server.name));
  }

  send(line: Message): void {
    try {
      this.#transport.send(format(line));
    } catch (error) {
      log("format_failed", { sid: this.state.sid, command: line.command, error: String(error) });
    }
  }

  deliver(event: NetworkEvent): void {
    if (!this.#dedupe.first(event.id)) return;

    const rendered = renderEvent(this.view, event);

    if (rendered !== null) this.send(rendered);
  }

  #onEvent(frame: EventFrame): void {
    if (frame.channel !== null) this.state.seen(frame.channel, frame.seq);

    if (frame.event.kind === "part" && frame.event.sid === this.state.sid) this.state.leave(frame.event.channel);

    this.deliver(frame.event);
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

    this.state.step = "closing";
    this.send(message("ERROR", [`Closing Link: ${this.state.host} (${reason})`]));
    this.#transport.close(reason);
    log("quit", { sid: this.state.sid, nick: this.state.nick, reason });

    await this.#uplink.quit(reason);
  }
}
