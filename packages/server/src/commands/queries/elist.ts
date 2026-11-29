import { matchMask } from "@nosplit/protocol";

import type { ListEntry } from "../../wire/frames.ts";

// LIST's first parameter: channels or masks (ELIST=M), !masks (N), and <n or >n user counts (U).
// Masks match if any does; every other condition must hold. C and T conditions are not offered and are ignored.
export function listFilter(param: string): (entry: ListEntry) => boolean {
  const masks: string[] = [];
  const conditions: ((entry: ListEntry) => boolean)[] = [];

  for (const token of param.split(",")) {
    const users = /^([<>])(\d+)$/.exec(token);

    if (users !== null) {
      const limit = Number(users[2]);

      conditions.push(users[1] === "<" ? (entry) => entry.users < limit : (entry) => entry.users > limit);
    } else if (token.startsWith("!")) {
      conditions.push((entry) => !matchMask(token.slice(1), entry.name));
    } else if (token !== "" && !/^[CT][<>]/.test(token)) {
      masks.push(token);
    }
  }

  return (entry) => (masks.length === 0 || masks.some((mask) => matchMask(mask, entry.name))) && conditions.every((holds) => holds(entry));
}
