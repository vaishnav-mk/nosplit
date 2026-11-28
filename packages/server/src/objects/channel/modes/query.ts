import { RPL } from "@nosplit/protocol";

import type { OpNumeric } from "../../../wire/modes.ts";
import type { ChannelStore } from "../store.ts";
import { readList } from "./lists.ts";

const LISTS = new Map<string, readonly [string, string, string]>([
  ["b", [RPL.BANLIST, RPL.ENDOFBANLIST, "End of channel ban list"]],
  ["e", [RPL.EXCEPTLIST, RPL.ENDOFEXCEPTLIST, "End of channel exception list"]],
  ["I", [RPL.INVEXLIST, RPL.ENDOFINVEXLIST, "End of channel invite exception list"]],
]);

export function listReplies(store: ChannelStore, channel: string, mode: string): readonly OpNumeric[] {
  const codes = LISTS.get(mode);

  if (codes === undefined) return [];

  const [item, end, text] = codes;
  const entries = readList(store, mode).map((entry) => ({ numeric: item, params: [channel, entry.mask, entry.by, String(entry.at)] }));

  return [...entries, { numeric: end, params: [channel, text] }];
}

// 324 and 329. Only members see the key itself, so k goes last: its missing arg can't shift l's.
export function modeIs(store: ChannelStore, channel: string, member: boolean): readonly OpNumeric[] {
  const key = store.setting("key");
  const limit = store.setting("limit");
  let letters = `+${store.setting("modes") ?? ""}`;
  const args: string[] = [];

  if (limit !== null) {
    letters += "l";
    args.push(limit);
  }

  if (key !== null) {
    letters += "k";

    if (member) args.push(key);
  }

  const created = Math.floor(Number(store.setting("created") ?? "0") / 1000);

  return [
    { numeric: RPL.CHANNELMODEIS, params: [channel, letters, ...args] },
    { numeric: RPL.CREATIONTIME, params: [channel, String(created)] },
  ];
}
