import { assert, fold } from "@nosplit/protocol";

import type { User } from "../../wire/events.ts";
import type { Joined } from "../../wire/frames.ts";
import { Auth } from "../registration/sasl.ts";

export const Step = { Connecting: "connecting", Registered: "registered", Closing: "closing" } as const;

export type Step = (typeof Step)[keyof typeof Step];

// Everything one connection knows about itself. Pure: no I/O, no timers.
export class SessionState {
  step: Step = Step.Connecting;
  nick: string | null = null;
  username: string | null = null;
  realname = "";
  account: string | null = null;
  // queries: AWAY message, null when here; secure for WHOIS 671.
  away: string | null = null;
  secure = false;
  // accounts: user modes held, sorted, e.g. "ow" (o from OPER, w for WALLOPS), and the SASL exchange.
  modes = "";
  readonly auth = new Auth();
  readonly caps = new Set<string>();
  // 0 until CAP LS; 302 enables values and cap-notify.
  capVersion = 0;
  // CAP LS or REQ before registration holds it until CAP END.
  negotiating = false;
  // Folded name -> display name and the last event seq seen from that channel.
  readonly channels = new Map<string, Joined>();
  // modes: folded name -> display name of channels we were invited to and haven't joined (INVITE with no params).
  readonly invited = new Map<string, string>();
  // ircv3: folded nick -> nick as given, for MONITOR.
  readonly monitor = new Map<string, string>();
  #counter = 0;

  constructor(
    readonly sid: string,
    readonly host: string,
  ) {}

  get registered(): boolean {
    return this.step === Step.Registered;
  }

  // The nick for numerics and CAP: "*" until registration completes, like Ergo.
  get target(): string {
    return this.step === Step.Connecting ? "*" : (this.nick ?? "*");
  }

  get user(): User | null {
    if (this.nick === null) return null;

    return this.withNick(this.nick);
  }

  // For code that runs once registered: registration needs a nick, and nothing clears one.
  get registeredUser(): User {
    assert(this.nick !== null, "a registered session has a nick");

    return this.withNick(this.nick);
  }

  get source(): string {
    return `${this.target}!${this.username ?? "*"}@${this.host}`;
  }

  get canRegister(): boolean {
    return this.step === Step.Connecting && this.nick !== null && this.username !== null && !this.negotiating;
  }

  withNick(nick: string): User {
    const away = this.away ?? undefined;
    const secure = this.secure || undefined;

    const modes = this.modes || undefined;

    return { nick, user: this.username ?? "*", host: this.host, realname: this.realname, account: this.account, away, secure, modes };
  }

  nextId(kind: string): string {
    this.#counter += 1;

    return `${kind}:${this.sid}:${this.#counter}`;
  }

  joined(channel: string): Joined | undefined {
    return this.channels.get(fold(channel));
  }

  join(name: string, seq: number): void {
    this.channels.set(fold(name), { name, seq });
  }

  leave(channel: string): void {
    this.channels.delete(fold(channel));
  }

  seen(channel: string, seq: number): void {
    const key = fold(channel);
    const joined = this.channels.get(key);

    if (joined !== undefined && seq > joined.seq) this.channels.set(key, { name: joined.name, seq });
  }
}
