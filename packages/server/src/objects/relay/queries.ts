import type { NickOwner } from "../../wire/frames.ts";
import type { ProfileChannel, SessionProfile } from "../../wire/queries.ts";
import type { Handler, RelayCore } from "./handlers.ts";
import type { Route } from "./routes.ts";

// Relay handlers for AWAY, WHO, WHOIS, WHOWAS and LUSERS. HANDLERS in handlers.ts points here.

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

    return replica === null || member === undefined ? [] : [{ name: replica.name, modes: member.modes }];
  });

  return { channels, signon: attachment.signon, active: attachment.active };
}

export const away: Handler<"away"> = async (core, sid, { id, user }) => {
  const attachment = core.attachment(sid);

  if (attachment !== null) core.save({ ...attachment, away: user.away });

  const ops = core.links.channelsOf(sid).map((channel) => core.links.op(channel, sid, { kind: "away", id, user }));

  await Promise.allSettled([core.nick(user.nick).update(sid, { user }), ...ops]);

  return { ok: true };
};

export const registered: Handler<"registered"> = async (core, sid, { user }) => {
  const attachment = core.attachment(sid);

  if (attachment !== null) core.save({ ...attachment, registered: true, signon: Date.now() });

  await core.nick(user.nick).update(sid, { user, registered: true });

  return { ok: true };
};

// Users matching a WHO mask, minus +i users who share no channel with the asker.
export const who: Handler<"who"> = async (core, sid, { mask }) => {
  const found = await core.directory.who(mask);
  const shared = new Set(core.links.channelsOf(sid).flatMap((name) => core.links.replica(name)?.view().members.map((member) => member.sid) ?? []));

  return found.filter((owner: NickOwner) => owner.sid === sid || owner.user.modes?.includes("i") !== true || shared.has(owner.sid));
};

export const profile: Handler<"profile"> = async (core, _sid, { name }) => {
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

export const whowas: Handler<"whowas"> = (core, _sid, { name }) => core.nick(name).whowas();

export const lusers: Handler<"lusers"> = (core) => core.directory.lusers();
