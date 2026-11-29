import { fold } from "@nosplit/protocol";

const TTL_MS = 30_000;

export interface Route {
  readonly relay: string;
  readonly sid: string;
}

interface Cached {
  readonly route: Route;
  readonly at: number;
}

// Where a nick's session lives, cached for DMs. Entries expire after 30 s or when delivery misses.
export class Routes {
  readonly #cache = new Map<string, Cached>();

  get(nick: string, now: number): Route | null {
    const cached = this.#cache.get(fold(nick));

    if (cached === undefined || now - cached.at > TTL_MS) return null;

    return cached.route;
  }

  set(nick: string, route: Route, now: number): void {
    this.#cache.set(fold(nick), { route, at: now });
  }

  forget(nick: string): void {
    this.#cache.delete(fold(nick));
  }
}

// Whether a session (holding `held`, undefined when it isn't here) should get a DM routed to `nick`.
// A cached route can outlive a nick change, so a DM only lands on the session that still holds the nick.
export function stillHolds(held: string | null | undefined, nick: string | undefined): boolean {
  if (held === undefined) return false;

  return nick === undefined || (held !== null && fold(held) === fold(nick));
}
