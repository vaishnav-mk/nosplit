import type { ServerInfo } from "./types.ts";
import { Casemapping } from "@nosplit/protocol";

export const defaultServer: ServerInfo = {
  name: "",
  network: "",
  chantypes: "#&",
  casemapping: Casemapping.Rfc1459,
  modes: { lists: "beI", always: "k", onSet: "l", flags: "imnpst", prefixes: "ov" },
  prefixChars: "@+",
};

/** Applies the tokens of one RPL_ISUPPORT line (without the target and trailing text). */
export function applyIsupport(info: ServerInfo, tokens: readonly string[]): ServerInfo {
  let next = info;

  for (const token of tokens) {
    const [key = "", value = ""] = token.split(/=(.*)/s);

    if (key === "NETWORK") next = { ...next, network: value };
    else if (key === "CHANTYPES") next = { ...next, chantypes: value };
    else if (key === "CASEMAPPING") next = { ...next, casemapping: value === "ascii" ? Casemapping.Ascii : Casemapping.Rfc1459 };
    else if (key === "PREFIX") {
      const match = /^\(([^)]*)\)(.*)$/.exec(value);

      const modes = match?.[1] ?? "",
        chars = match?.[2] ?? "";

      if (modes.length === chars.length) next = { ...next, prefixChars: chars, modes: { ...next.modes, prefixes: modes } };
    } else if (key === "CHANMODES") {
      const [lists = "", always = "", onSet = "", flags = ""] = value.split(",");
      next = { ...next, modes: { ...next.modes, lists, always, onSet, flags } };
    }
  }

  return next;
}

/** Splits "@+nick!user@host" into its prefixes (rank-ordered) and nick. */
export interface Prefixed {
  readonly prefixes: string;
  readonly nick: string;
}

export function splitPrefixed(info: ServerInfo, entry: string): Prefixed {
  let i = 0;

  while (i < entry.length && info.prefixChars.includes(entry.charAt(i))) i++;

  return { prefixes: sortPrefixes(info, entry.slice(0, i)), nick: entry.slice(i).split("!")[0] ?? "" };
}

export function sortPrefixes(info: ServerInfo, prefixes: string): string {
  return [...new Set(prefixes)].toSorted((a, b) => info.prefixChars.indexOf(a) - info.prefixChars.indexOf(b)).join("");
}

export function rank(info: ServerInfo, prefixes: string): number {
  const first = prefixes.charAt(0);

  return first ? info.prefixChars.indexOf(first) : info.prefixChars.length;
}
