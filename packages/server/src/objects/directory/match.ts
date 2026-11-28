import { formatSource, matchMask } from "@nosplit/protocol";

import type { User } from "../../wire/events.ts";

// WHO <mask>: "*" and "0" match everyone; a mask with ! or @ matches nick!user@host;
// otherwise nick, username, host or realname (https://modern.ircdocs.horse/#who-message).
export function matchesWho(mask: string, user: User): boolean {
  if (mask === "*" || mask === "0") return true;

  if (mask.includes("!") || mask.includes("@")) return matchMask(mask, formatSource({ nick: user.nick, user: user.user, host: user.host }));

  return [user.nick, user.user, user.host, user.realname].some((field) => matchMask(mask, field));
}

export function isMask(mask: string): boolean {
  return mask === "0" || mask.includes("*") || mask.includes("?");
}
