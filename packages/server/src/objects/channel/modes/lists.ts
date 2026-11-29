import { fold, formatSource, matchMask } from "@nosplit/protocol";
import * as v from "valibot";

import { ChannelMode } from "../../../shared/irc/limits.ts";
import type { User } from "../../../wire/events.ts";
import { jsonSetting, Setting, type ChannelStore } from "../store/store.ts";

// The b, e and I lists live in settings as JSON, so they go when the channel empties, like other modes.
const MaskListSchema = v.array(
  v.object({
    mask: v.string(),
    by: v.string(),
    // Unix seconds.
    at: v.number(),
  }),
);

export type MaskEntry = v.InferOutput<typeof MaskListSchema>[number];

export function readList(store: ChannelStore, mode: string): readonly MaskEntry[] {
  return jsonSetting(store, `list:${mode}`, MaskListSchema) ?? [];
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
  return listed(store, ChannelMode.Ban, user) && !listed(store, ChannelMode.Except, user);
}

// Invites are sids, consumed by the next join; they bypass +i, +l and bans but not +k.
export function invites(store: ChannelStore): readonly string[] {
  return jsonSetting(store, Setting.Invites, v.array(v.string())) ?? [];
}

export function setInvites(store: ChannelStore, sids: readonly string[]): void {
  store.set(Setting.Invites, sids.length === 0 ? null : JSON.stringify(sids));
}
