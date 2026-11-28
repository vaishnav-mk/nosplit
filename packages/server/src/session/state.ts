import { fold } from "@nosplit/protocol";

import type { User } from "../wire/events.ts";
import type { Joined } from "../wire/frames.ts";

export type Step = "connecting" | "registered" | "closing";

// Everything one connection knows about itself. Pure: no I/O, no timers.
export class SessionState {
  step: Step = "connecting";
  nick: string | null = null;
  username: string | null = null;
  realname = "";
  account: string | null = null;
  readonly caps = new Set<string>();
  // 0 until CAP LS; 302 enables values and cap-notify.
  capVersion = 0;
  // CAP LS or REQ before registration holds it until CAP END.
  negotiating = false;
  // Folded name -> display name and the last event seq seen from that channel.
  readonly channels = new Map<string, Joined>();
  #counter = 0;

  constructor(
    readonly sid: string,
    readonly host: string,
  ) {}

  get registered(): boolean {
    return this.step === "registered";
  }

  // The nick for numerics: "*" before one is set.
  get target(): string {
    return this.nick ?? "*";
  }

  get user(): User | null {
    if (this.nick === null) return null;

    return { nick: this.nick, user: this.username ?? "*", host: this.host, realname: this.realname, account: this.account };
  }

  get source(): string {
    return `${this.target}!${this.username ?? "*"}@${this.host}`;
  }

  get canRegister(): boolean {
    return this.step === "connecting" && this.nick !== null && this.username !== null && !this.negotiating;
  }

  withNick(nick: string): User {
    return { nick, user: this.username ?? "*", host: this.host, realname: this.realname, account: this.account };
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
