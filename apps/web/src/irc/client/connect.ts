import { fold, utf8Length, type Casemapping } from "@nosplit/protocol";

/** What a fresh connection asks for after 001, besides the channels a refresh rejoins. */
export interface Autojoin {
  /** Channels already rejoining, in order (see rejoinOrder). */
  readonly rejoin: readonly string[];
  readonly favourites: readonly string[];
  /** Nicks to MONITOR. */
  readonly buddies: readonly string[];
  readonly casemapping: Casemapping;
}

// Well under 512 bytes with the prefix and CRLF, whatever the server's source adds when it echoes.
const MAX_BYTES = 400;

/** `head` followed by comma lists of `items`, as many lines as it takes to stay short. */
export function commaLines(head: string, items: readonly string[]): string[] {
  const lines: string[] = [];
  let current: string[] = [];

  for (const item of items) {
    if (current.length > 0 && utf8Length(`${head}${[...current, item].join(",")}`) > MAX_BYTES) {
      lines.push(`${head}${current.join(",")}`);
      current = [];
    }

    current.push(item);
  }

  return current.length > 0 ? [...lines, `${head}${current.join(",")}`] : lines;
}

/**
 * JOINs for favourites not already rejoining, then the rejoins (so the channel that was active still
 * joins last and keeps focus), then MONITOR for the buddy list.
 */
export function connectLines({ rejoin, favourites, buddies, casemapping }: Autojoin): string[] {
  const seen = new Set(rejoin.map((name) => fold(name, casemapping)));
  const extra: string[] = [];

  for (const name of favourites) {
    if (seen.has(fold(name, casemapping))) continue;
    seen.add(fold(name, casemapping));
    extra.push(name);
  }

  return [...commaLines("JOIN ", [...extra, ...rejoin]), ...commaLines("MONITOR + ", buddies)];
}
