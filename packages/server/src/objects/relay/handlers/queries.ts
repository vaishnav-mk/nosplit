import { UserMode } from "../../../shared/irc/limits.ts";
import type { NickOwner, RequestKind } from "../../../wire/frames.ts";
import { OpKind } from "../../../wire/ops.ts";
import type { Lusers, ProfileChannel, SessionProfile } from "../../../wire/queries.ts";
import { USER_SHARD_NAMES } from "../../directory/shards.ts";
import type { Route } from "../sessions/routes.ts";
import type { Handler, RelayCore } from "./handlers.ts";

// Relay handlers for AWAY, WHO, WHOIS, WHOWAS and LUSERS. HANDLERS in handlers.ts points here.

// WHO * on a big network stops here (each shard also stops at its own 500).
const WHO_LIMIT = 500;

// How long a welcome burst may reuse this isolate's last LUSERS answer.
const LUSERS_CACHE_MS = 2000;

let cachedLusers: { readonly at: number; readonly lusers: Lusers } | null = null;

// Idle time in WHOIS counts from the last PRIVMSG or NOTICE.
export function touch(core: RelayCore, sid: string): void {
  const attachment = core.attachment(sid);

  if (attachment !== null) core.save({ ...attachment, active: Date.now() });
}

// The recipient's away message for RPL_AWAY, read from its relay's attachment.
export async function awayOf(core: RelayCore, route: Route): Promise<string | undefined> {
  const attachment = route.relay === core.name ? core.attachment(route.sid) : await core.relays.getByName(route.relay).attachment(route.sid);

  return attachment?.away;
}

// What this relay knows about one of its sessions: channels with its prefixes, signon, last message.
export function profileOf(core: RelayCore, sid: string): SessionProfile | null {
  const attachment = core.attachment(sid);

  if (attachment === null) return null;

  const channels = core.links.channelsOf(sid).flatMap((folded): ProfileChannel[] => {
    const replica = core.links.replica(folded);
    const member = replica?.localMembers().find((local) => local.sid === sid);

    return replica === null || member === undefined ? [] : [{ name: replica.name, modes: member.modes, channelModes: replica.modes }];
  });

  return { channels, signon: attachment.signon, active: attachment.active };
}

export const away: Handler<typeof RequestKind.Away> = async (core, sid, { id, user }) => {
  const attachment = core.attachment(sid);

  if (attachment !== null) core.save({ ...attachment, away: user.away });

  const ops = core.links.channelsOf(sid).map((channel) => core.links.op(channel, sid, { kind: OpKind.Away, id, user }));

  await Promise.allSettled([core.nick(user.nick).update(sid, { user }), ...ops]);

  return { ok: true };
};

export const registered: Handler<typeof RequestKind.Registered> = async (core, sid, { user }) => {
  const attachment = core.attachment(sid);

  if (attachment !== null) core.save({ ...attachment, registered: true, signon: Date.now() });

  await core.nick(user.nick).update(sid, { user, registered: true });

  return { ok: true };
};

// Users matching a WHO mask, minus +i users who share no channel with the asker.
export const who: Handler<typeof RequestKind.Who> = async (core, sid, { mask }) => {
  const shards = await Promise.all(USER_SHARD_NAMES.map((name) => core.bindings.DIRECTORY.getByName(name).who(mask)));
  // A nick change briefly holds a row in two shards; one per session.
  const found = [...new Map(shards.flat().map((owner) => [owner.sid, owner])).values()].slice(0, WHO_LIMIT);
  const shared = new Set(core.links.channelsOf(sid).flatMap((name) => core.links.replica(name)?.view().members.map((member) => member.sid) ?? []));

  return found.filter((owner: NickOwner) => owner.sid === sid || owner.user.modes?.includes(UserMode.Invisible) !== true || shared.has(owner.sid));
};

export const profile: Handler<typeof RequestKind.Profile> = async (core, _sid, { name }) => {
  const owner = await core.nick(name).owner();

  if (owner === null) return null;

  const found =
    owner.relay === core.name
      ? profileOf(core, owner.sid)
      : await core.relays
          .getByName(owner.relay)
          .profile(owner.sid)
          .catch(() => null);

  const signon = found?.signon ?? owner.since;

  return { owner, channels: found?.channels ?? [], signon, active: found?.active ?? signon };
};

export const whowas: Handler<typeof RequestKind.Whowas> = (core, _sid, { name }) => core.nick(name).whowas();

// Sums the user shards; the "directory" object adds the channel count and keeps the peak.
export const lusers: Handler<typeof RequestKind.Lusers> = async (core, _sid, { cached }) => {
  const now = Date.now();

  if (cached === true && cachedLusers !== null && now - cachedLusers.at < LUSERS_CACHE_MS) return cachedLusers.lusers;

  const shards = await Promise.all(USER_SHARD_NAMES.map((name) => core.bindings.DIRECTORY.getByName(name).userCounts()));
  const sum = (pick: (counts: (typeof shards)[number]) => number): number => shards.reduce((total, counts) => total + pick(counts), 0);
  const users = sum((counts) => counts.users);
  const { channels, max } = await core.directory.summary(users);
  const result = { users, invisible: sum((counts) => counts.invisible), unregistered: sum((counts) => counts.unregistered), opers: sum((counts) => counts.opers), channels, max };

  cachedLusers = { at: now, lusers: result };

  return result;
};
