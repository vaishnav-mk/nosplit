import { fold } from "@nosplit/protocol";

import type { ChannelStore, StoredMember } from "../../src/objects/channel/store.ts";
import type { NetworkEvent, Sequenced } from "../../src/wire/events.ts";

// ChannelStore for unit tests: same contract as SqlStore, in memory.
export class MemoryStore implements ChannelStore {
  #members: StoredMember[] = [];
  #settings = new Map<string, string>();
  readonly #history: Sequenced[] = [];

  member(sid: string): StoredMember | null {
    return this.#members.find((member) => member.sid === sid) ?? null;
  }

  memberByNick(nick: string): StoredMember | null {
    return this.#members.find((member) => fold(member.user.nick) === fold(nick)) ?? null;
  }

  members(): readonly StoredMember[] {
    return this.#members;
  }

  count(): number {
    return this.#members.length;
  }

  put(member: StoredMember): void {
    const index = this.#members.findIndex((existing) => existing.sid === member.sid);

    this.#members = index === -1 ? [...this.#members, member] : this.#members.with(index, member);
  }

  remove(sid: string): void {
    this.#members = this.#members.filter((member) => member.sid !== sid);
  }

  setting(key: string): string | null {
    return this.#settings.get(key) ?? null;
  }

  set(key: string, value: string | null): void {
    if (value === null) this.#settings.delete(key);
    else this.#settings.set(key, value);
  }

  reset(): void {
    this.#settings = new Map();
  }

  append(event: NetworkEvent): number {
    const seq = this.seq() + 1;

    this.#history.push({ seq, event });

    return seq;
  }

  since(seq: number, limit: number): readonly Sequenced[] {
    return this.#history.filter((item) => item.seq > seq).slice(0, limit);
  }

  seq(): number {
    return this.#history.at(-1)?.seq ?? 0;
  }
}
