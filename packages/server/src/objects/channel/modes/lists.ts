import { fold, formatSource, matchMask } from "@nosplit/protocol";

import type { User } from "../../../wire/events.ts";
import type { ChannelStore } from "../store.ts";

// The b, e and I lists live in settings as JSON, so they go when the channel empties, like other modes.
export interface MaskEntry {
  readonly mask: string;
  readonly by: string;
  // Unix seconds.
  readonly at: number;
}

export function readList(store: ChannelStore, mode: string): readonly MaskEntry[] {
  const raw = store.setting(`list:${mode}`);

  return raw === null ? [] : JSON.parse(raw);
}

export function writeList(store: ChannelStore, mode: string, entries: readonly MaskEntry[]): void {
  store.set(`list:${mode}`, entries.length === 0 ? null : JSON.stringify(entries));
}

export function findMask(entries: readonly MaskEntry[], mask: string): MaskEntry | undefined {
  return entries.find((entry) => fold(entry.mask) === fold(mask));
}

export function listed(store: ChannelStore, mode: string, user: User): boolean {
  const source = formatSource(user);

  return readList(store, mode).some((entry) => matchMask(entry.mask, source));
}

// Banned and not excepted (+e).
export function banned(store: ChannelStore, user: User): boolean {
  return listed(store, "b", user) && !listed(store, "e", user);
}

// Invites are sids, consumed by the next join; they bypass +i, +l and bans but not +k.
export function invites(store: ChannelStore): readonly string[] {
  const raw = store.setting("invites");

  return raw === null ? [] : JSON.parse(raw);
}

export function setInvites(store: ChannelStore, sids: readonly string[]): void {
  store.set("invites", sids.length === 0 ? null : JSON.stringify(sids));
}
