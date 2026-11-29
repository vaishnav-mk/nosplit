import type * as v from "valibot";

import { decodeJson, Invalid } from "../../../shared/decode.ts";
import type { Member, NetworkEvent, Sequenced } from "../../../wire/events.ts";

// Exclusive seq bounds for a chathistory read; newest picks the last `limit` matches instead of the first.
export interface HistoryRange {
  readonly after: number;
  readonly before: number;
  readonly limit: number;
  readonly newest: boolean;
}

export interface StoredMember extends Member {
  // Set while the member's relay has no link here; the sweep quits it after the grace period.
  readonly detachedAt: number | null;
}

// Channel settings by key; `topic` holds JSON, the rest plain strings. Stored, so a value never changes.
export const Setting = { Name: "name", Modes: "modes", Key: "key", Limit: "limit", Topic: "topic", Created: "created", Invites: "invites" } as const;

export type Setting = (typeof Setting)[keyof typeof Setting];

// b, e and I lists live under `list:<mode>`.
export type SettingKey = Setting | `list:${string}`;

// What ops may read and write. SqlStore backs it in the object; tests use an in-memory one.
export interface ChannelStore {
  member(sid: string): StoredMember | null;
  memberByNick(nick: string): StoredMember | null;
  members(): readonly StoredMember[];
  count(): number;
  // Relays holding a member with a prefix mode: who sees an auditorium's presence events.
  privilegedRelays(): ReadonlySet<string>;
  put(member: StoredMember): void;
  remove(sid: string): void;
  setting(key: SettingKey): string | null;
  set(key: SettingKey, value: string | null): void;
  // An empty channel ceases to exist: settings go, history and seq stay.
  reset(): void;
  append(event: NetworkEvent): number;
  since(seq: number, limit: number): readonly Sequenced[];
  seq(): number;
  // Chathistory: messages everyone in the channel saw (no STATUSMSG), oldest first.
  messages(range: HistoryRange): readonly Sequenced[];
  // The seq of the message with this msgid, or null when it has expired or never was.
  seqOf(msgid: string): number | null;
  // The last seq at or before a time in ms, 0 if none.
  seqAt(at: number): number;
}

// A JSON setting, or null when unset or unreadable (written by other code): logged and left for the next write.
export function jsonSetting<S extends v.GenericSchema>(store: ChannelStore, key: SettingKey, schema: S): v.InferInput<S> | null {
  const raw = store.setting(key);

  return raw === null ? null : decodeJson(schema, raw, Invalid.Row, { setting: key });
}
