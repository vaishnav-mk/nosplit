import { rank } from "./isupport.ts";
import type { Member, ServerInfo } from "./types.ts";

export function sortMembers(info: ServerInfo, members: Iterable<Member>): Member[] {
  return [...members].toSorted(
    (a, b) => rank(info, a.prefixes) - rank(info, b.prefixes) || a.nick.localeCompare(b.nick, "en", { sensitivity: "base" }),
  );
}

/** irssi's "Total of N nicks [x ops, y halfops, z voices, w normal]". */
export function memberTotals(info: ServerInfo, members: readonly Member[]): string {
  const counts = { ops: 0, halfops: 0, voices: 0, normal: 0 };
  const op = info.prefixChars.indexOf("@");

  for (const { prefixes } of members) {
    const first = prefixes.charAt(0);

    if (first === "") counts.normal++;
    else if (first === "+") counts.voices++;
    else if (first === "%") counts.halfops++;
    else if (op < 0 || info.prefixChars.indexOf(first) <= op) counts.ops++;
    else counts.normal++;
  }

  return `Total of ${members.length} nicks [${counts.ops} ops, ${counts.halfops} halfops, ${counts.voices} voices, ${counts.normal} normal]`;
}
