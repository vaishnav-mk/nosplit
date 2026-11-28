import type { Member, NetworkEvent, Sequenced } from "../../wire/events.ts";

export interface StoredMember extends Member {
  // Set while the member's relay has no link here; the sweep quits it after the grace period.
  readonly detachedAt: number | null;
}

// What ops may read and write. SqlStore backs it in the object; tests use an in-memory one.
export interface ChannelStore {
  member(sid: string): StoredMember | null;
  memberByNick(nick: string): StoredMember | null;
  members(): readonly StoredMember[];
  count(): number;
  put(member: StoredMember): void;
  remove(sid: string): void;
  setting(key: string): string | null;
  set(key: string, value: string | null): void;
  // An empty channel ceases to exist: settings go, history and seq stay.
  reset(): void;
  append(event: NetworkEvent): number;
  since(seq: number, limit: number): readonly Sequenced[];
  seq(): number;
}
