import { utf8Length } from "./text.ts";

// modern.ircdocs.horse forbids " ,*?!@" and a leading "$:", channel type or prefix. Ergo also
// rejects "." and ":" anywhere and a leading "-", and only printable ASCII under CASEMAPPING=ascii.
const NICK_FORBIDDEN = /[ ,*?!@.:]/;
const NICK_LEAD_FORBIDDEN = /^[$#&~@%+-]/;
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;

export function isValidNick(nick: string, maxLength: number): boolean {
  return PRINTABLE_ASCII.test(nick) && nick.length <= maxLength && !NICK_FORBIDDEN.test(nick) && !NICK_LEAD_FORBIDDEN.test(nick);
}

// Channel names may not contain space, BELL (^G) or comma (modern.ircdocs.horse); we also refuse all
// C0 controls and DEL. A lone channel type ("#") is not a name.
export function isChannelName(name: string, chantypes: string, maxLength: number): boolean {
  const first = name[0];

  if (first === undefined || !chantypes.includes(first) || name.length < 2 || utf8Length(name) > maxLength) return false;

  for (const char of name) {
    if (char <= " " || char === "," || char === "\x7f") return false;
  }

  return true;
}
