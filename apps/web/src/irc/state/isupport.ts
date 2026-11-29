import type { ServerInfo } from "./types.ts";
import { Casemapping } from "@nosplit/protocol";
import { match } from "ts-pattern";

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

    next = match(key)
      .with("NETWORK", () => ({ ...next, network: value }))
      .with("CHANTYPES", () => ({ ...next, chantypes: value }))
      .with("CASEMAPPING", () => ({ ...next, casemapping: value === Casemapping.Ascii ? Casemapping.Ascii : Casemapping.Rfc1459 }))
      .with("PREFIX", () => {
        const parts = /^\(([^)]*)\)(.*)$/.exec(value);

        const modes = parts?.[1] ?? "",
          chars = parts?.[2] ?? "";

        return modes.length === chars.length ? { ...next, prefixChars: chars, modes: { ...next.modes, prefixes: modes } } : next;
      })
      .with("CHANMODES", () => {
        const [lists = "", always = "", onSet = "", flags = ""] = value.split(",");

        return { ...next, modes: { ...next.modes, lists, always, onSet, flags } };
      })
      .otherwise(() => next);
  }

  return next;
}

/** Splits "@+nick!user@host" into its prefixes (rank-ordered), nick and "user@host" ("" without one). */
export interface Prefixed {
  readonly prefixes: string;
  readonly nick: string;
  readonly userhost: string;
}

export function splitPrefixed(info: ServerInfo, entry: string): Prefixed {
  let i = 0;

  while (i < entry.length && info.prefixChars.includes(entry.charAt(i))) i++;

  const [nick = "", userhost = ""] = entry.slice(i).split("!");

  return { prefixes: sortPrefixes(info, entry.slice(0, i)), nick, userhost };
}

export function sortPrefixes(info: ServerInfo, prefixes: string): string {
  return [...new Set(prefixes)].toSorted((a, b) => info.prefixChars.indexOf(a) - info.prefixChars.indexOf(b)).join("");
}

export function rank(info: ServerInfo, prefixes: string): number {
  const first = prefixes.charAt(0);

  return first ? info.prefixChars.indexOf(first) : info.prefixChars.length;
}
