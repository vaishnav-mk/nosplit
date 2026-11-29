import { isAuditorium, PRESENCE } from "../../shared/auditorium.ts";
import type { ChannelView, Member, Sequenced } from "../../wire/events.ts";
import type { ChannelFrame } from "../../wire/frames.ts";
import type { ChannelStore } from "./store.ts";

// The member an op acted for, as it was before the op (a quit removes it).
export type Subject = Pick<Member, "sid" | "relay" | "modes">;

export interface FanoutHost {
  // Sends to every link of these relays, or to every link when null.
  send(relays: ReadonlySet<string> | null, data: string): void;
  view(): ChannelView;
}

// Relays an event must reach, null for all. In an auditorium (+u) an unprivileged member's presence goes only to
// relays holding privileged members, who see it, and to its own relay, which needs it for delivery and NAMES. That
// makes a join cost O(relays with ops) instead of O(relays): the point of +u in a channel of 50k.
export function audienceOf(item: Sequenced, modes: string, subject: Subject | null, privileged: ReadonlySet<string>): ReadonlySet<string> | null {
  const { event } = item;

  if (!isAuditorium(modes) || !PRESENCE.has(event.kind)) return null;

  const who = event.kind === "join" ? { relay: event.relay, modes: event.modes } : subject?.sid === event.sid ? subject : null;

  return who === null || who.modes !== "" ? null : new Set([...privileged, who.relay]);
}

// Broadcasts a channel's events to its relay links. Relays outside an auditorium's privileged set keep a partial
// replica (privileged members plus their own), so a relay that gains a privileged member gets a full snapshot.
export class Fanout {
  readonly #host: FanoutHost;
  readonly #store: ChannelStore;
  #privileged: ReadonlySet<string> | null = null;

  constructor(host: FanoutHost, store: ChannelStore) {
    this.#host = host;
    this.#store = store;
  }

  publish(items: readonly Sequenced[], subject: Subject | null, modesBefore: string): void {
    const modes = this.#store.setting("modes") ?? "";
    const auditorium = isAuditorium(modes);
    const privileged = auditorium ? this.#store.privilegedRelays() : new Set<string>();

    for (const item of items) this.#host.send(audienceOf(item, modes, subject, privileged), JSON.stringify({ t: "event", item } satisfies ChannelFrame));

    if (!auditorium) {
      // -u: every relay needs the whole member list again.
      if (isAuditorium(modesBefore)) this.#resync(null);

      this.#privileged = null;

      return;
    }

    const known = this.#privileged ?? privileged;
    const fresh = new Set(privileged.values().filter((relay) => !known.has(relay)));

    this.#privileged = privileged;

    if (fresh.size > 0) this.#resync(fresh);
  }

  // The snapshot a newly linked relay starts from.
  snapshot(relay: string): ChannelView {
    const view = this.#host.view();

    if (!isAuditorium(view.modes) || this.#store.privilegedRelays().has(relay)) return view;

    return { ...view, members: view.members.filter((member) => member.modes !== "" || member.relay === relay) };
  }

  #resync(relays: ReadonlySet<string> | null): void {
    this.#host.send(relays, JSON.stringify({ t: "snapshot", view: this.#host.view() } satisfies ChannelFrame));
  }
}
