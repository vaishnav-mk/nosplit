import { defined, formatSource } from "@nosplit/protocol";

import { isAuditorium, PRESENCE, visibleMembers } from "../../../shared/irc/auditorium.ts";
import { CHANNEL_MODES, DEFAULT_CHANNEL_MODES } from "../../../shared/irc/limits.ts";
import { EventKind, type ChannelView, type Member, type NetworkEvent, type Sequenced, type Topic, type User } from "../../../wire/events.ts";

type Applier<E extends NetworkEvent> = (replica: Replica, event: E) => void;

type Appliers = { readonly [K in EventKind]: Applier<Extract<NetworkEvent, { kind: K }>> };

// How each event kind changes a relay's copy of a channel. Add an entry with every new event kind.
const APPLIERS: Appliers = {
  join: (replica, event) => replica.put({ sid: event.sid, relay: event.relay, user: event.from, modes: event.modes, joinedAt: event.at }),
  part: (replica, event) => replica.remove(event.sid),
  quit: (replica, event) => replica.remove(event.sid),
  message: () => undefined,
  nick: (replica, event) => replica.rename(event.sid, event.nick),
  away: (replica, event) => replica.updateUser(event.sid, event.from),
  account: (replica, event) => replica.updateUser(event.sid, event.from),
  kill: () => undefined,
  setname: (replica, event) => replica.updateUser(event.sid, event.from),
  monitor: () => undefined,
  wallops: () => undefined,
  mode: (replica, event) => {
    for (const member of event.members) replica.put(member);

    for (const { add, mode } of event.changes) {
      if (CHANNEL_MODES.flags.includes(mode)) replica.modes = add ? [...new Set([...replica.modes, mode])].sort().join("") : replica.modes.replace(mode, "");
    }
  },
  kick: (replica, event) => replica.remove(event.target),
  invite: () => undefined,
  topic: (replica, event) => {
    const { from } = event;

    replica.topic = event.topic === "" ? null : { text: event.topic, by: formatSource(from), at: event.at };
  },
};

// A relay's read replica of one linked channel: answers NAMES/WHO/TOPIC and knows which local sessions to deliver to.
export class Replica {
  readonly name: string;
  seq: number;
  topic: Topic | null;
  modes: string;
  // Sessions on this relay that are members.
  readonly local = new Set<string>();
  // Local members holding a prefix mode: who sees an auditorium's presence events.
  readonly #privileged = new Set<string>();
  readonly #members = new Map<string, Member>();
  readonly #relay: string;

  constructor(view: ChannelView, relay: string) {
    this.name = view.name;
    this.seq = view.seq;
    this.topic = view.topic;
    this.modes = view.modes ?? DEFAULT_CHANNEL_MODES;
    this.#relay = relay;

    for (const member of view.members) this.put(member);
  }

  // Applies one event and returns the local sessions that should see it: members before or after. In an auditorium
  // an unprivileged member's presence reaches only privileged members and itself.
  apply(item: Sequenced): ReadonlySet<string> {
    const { event } = item;
    // SAFETY: APPLIERS maps every kind to the applier for exactly that kind's event. A newer channel's unknown kind
    // throws here, before the replica changes.
    const applier = defined(APPLIERS[event.kind], `no applier for event kind ${event.kind}`) as Applier<NetworkEvent>;
    const subject = event.kind === EventKind.Join ? event.modes : (this.#members.get(event.sid)?.modes ?? "");
    const narrow = isAuditorium(this.modes) && PRESENCE.has(event.kind) && subject === "";
    // An account event with the account unchanged is a user mode change: replicas take it, clients see nothing.
    const quiet = event.kind === EventKind.Account && this.#members.get(event.sid)?.user.account === event.from.account;
    const targets = new Set(narrow ? this.#privileged : this.local);

    if (narrow && this.local.has(event.sid)) targets.add(event.sid);

    this.seq = Math.max(this.seq, item.seq);
    applier(this, event);

    if (quiet) return new Set();

    for (const sid of narrow ? this.#privileged : this.local) targets.add(sid);

    if (narrow && this.local.has(event.sid)) targets.add(event.sid);

    return targets;
  }

  put(member: Member): void {
    this.#members.set(member.sid, member);

    // A member that reattached elsewhere is no longer ours to deliver to, or to quit.
    if (member.relay !== this.#relay) {
      this.local.delete(member.sid);
      this.#privileged.delete(member.sid);

      return;
    }

    this.local.add(member.sid);

    if (member.modes === "") this.#privileged.delete(member.sid);
    else this.#privileged.add(member.sid);
  }

  updateUser(sid: string, user: User): void {
    const member = this.#members.get(sid);

    if (member !== undefined) this.#members.set(sid, { ...member, user });
  }

  remove(sid: string): void {
    this.#members.delete(sid);
    this.local.delete(sid);
    this.#privileged.delete(sid);

    // The channel resets when it empties; a relay that stays linked must not serve the old topic or modes.
    if (this.#members.size === 0) {
      this.topic = null;
      this.modes = DEFAULT_CHANNEL_MODES;
    }
  }

  rename(sid: string, nick: string): void {
    const member = this.#members.get(sid);

    if (member !== undefined) this.#members.set(sid, { ...member, user: { ...member.user, nick } });
  }

  // A member reattached through this relay.
  adopt(sid: string): void {
    const member = this.#members.get(sid);

    if (member !== undefined) this.put({ ...member, relay: this.#relay });
  }

  localMembers(): readonly Member[] {
    return [...this.local].flatMap((sid) => this.#members.get(sid) ?? []);
  }

  // The channel as `viewer` (a sid) may list it; without names, no members at all.
  view(viewer?: string, names = true): ChannelView {
    const all = names ? [...this.#members.values()] : [];
    const members = viewer === undefined ? all : visibleMembers(all, this.modes, viewer);

    return { name: this.name, seq: this.seq, topic: this.topic, members, modes: this.modes };
  }
}
