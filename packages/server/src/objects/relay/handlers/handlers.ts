import { fold } from "@nosplit/protocol";

import { ChatCommand, type NetworkEvent } from "../../../wire/events.ts";
import { FrameType, type Counts, type ListEntry, type RelayFrame, type ReplyOf, type RequestKind, type RequestOf } from "../../../wire/frames.ts";
import { OpKind } from "../../../wire/ops.ts";
import type { Channel } from "../../channel/channel.ts";
import type { Directory } from "../../directory/directory.ts";
import type { Nick } from "../../nick/nick.ts";
import type { ChannelLinks } from "../channels/links.ts";
import type { Relay } from "../relay.ts";
import type { Routes } from "../sessions/routes.ts";
import { ACCOUNT_HANDLERS } from "./accounts.ts";
import * as ircv3 from "./ircv3.ts";
import { missingChannel, republish } from "./presence.ts";
import * as queries from "./queries.ts";

export interface Attachment {
  readonly sid: string;
  readonly nick: string | null;
  // queries: away message (RPL_AWAY on DMs), registration, signon and last message (WHOIS 317).
  readonly away?: string | undefined;
  readonly registered?: boolean | undefined;
  readonly signon?: number | undefined;
  readonly active?: number | undefined;
}

// What request handlers need from the Relay object. The object implements it over env and ctx.
export interface RelayCore {
  readonly name: string;
  readonly links: ChannelLinks;
  readonly routes: Routes;
  attachment(sid: string): Attachment | null;
  save(attachment: Attachment): void;
  deliver(sids: Iterable<string>, frame: RelayFrame): void;
  deliverTo(sid: string, event: NetworkEvent, nick?: string): boolean;
  nick(name: string): DurableObjectStub<Nick>;
  readonly relays: DurableObjectNamespace<Relay>;
  channel(name: string): DurableObjectStub<Channel>;
  readonly directory: DurableObjectStub<Directory>;
  counts(): Promise<Counts>;
  // scale: LIST through the relay's cache.
  list(): Promise<readonly ListEntry[]>;
  report(): void;
  // accounts: ACCOUNT, POOL and NOSPLIT_OPERS, and WALLOPS to every local session.
  readonly bindings: Env;
  broadcast(event: NetworkEvent): void;
}

export type Handler<K extends RequestKind> = (core: RelayCore, sid: string, body: RequestOf<K>) => Promise<ReplyOf<K>>;

export type Handlers = { readonly [K in RequestKind]: Handler<K> };

// Leaves every channel and frees the nick. Runs for QUIT and again, as a no-op, when the socket closes.
export async function quitSession(core: RelayCore, attachment: Attachment, reason: string): Promise<void> {
  const { sid, nick } = attachment;

  core.save({ sid, nick: null });

  const id = `quit:${sid}`;

  await Promise.allSettled(core.links.channelsOf(sid).map((channel) => core.links.op(channel, sid, { kind: OpKind.Quit, id, reason })));

  if (nick !== null) await core.nick(nick).release(sid);
}

// Directory lists every channel with members. When it can't answer (older code during a deploy), ask the channel.
function listed(core: RelayCore, name: string): Promise<boolean> {
  return core.directory.listed(name).catch(() => true);
}

// One handler per request kind in wire/frames.ts RelayRequests.
export const HANDLERS: Handlers = {
  ...ACCOUNT_HANDLERS,
  async hello(core, sid, hello) {
    const { user, channels } = hello;

    // Sessions from before `registered` say hello only once registered.
    core.save({ sid, nick: user?.nick ?? null, away: user?.away, registered: hello.registered ?? user !== null });
    core.report();

    if (user === null) return { ok: true };

    await republish({ relay: core.name, claim: (name, owner) => core.nick(name).claim(owner), watch: (name, watcher) => core.nick(name).watch(watcher, core.name) }, sid, hello);

    for (const joined of channels) {
      const reply = await core.links.op(joined.name, sid, { kind: OpKind.Attach, user, seq: joined.seq }).catch(() => null);

      for (const item of reply?.ok === true ? reply.replay : []) {
        core.deliver([sid], { t: FrameType.Event, channel: joined.name, seq: item.seq, event: item.event });
      }
    }

    return { ok: true };
  },
  async nick(core, sid, { id, user, old }) {
    const registered = core.attachment(sid)?.registered;

    if (!(await core.nick(user.nick).claim({ sid, relay: core.name, user, since: Date.now(), registered }))) return { ok: false };

    await Promise.allSettled(core.links.channelsOf(sid).map((channel) => core.links.op(channel, sid, { kind: OpKind.Nick, id, user })));

    if (old !== null && fold(old) !== fold(user.nick)) {
      core.routes.forget(old);
      await core.nick(old).release(sid);
    }

    core.save({ ...core.attachment(sid), sid, nick: user.nick });

    return { ok: true };
  },
  async op(core, sid, { channel, op, names }) {
    if (op.kind === OpKind.Message) queries.touch(core, sid);

    const missing = core.links.replica(channel) === null ? missingChannel(op, fold(channel)) : null;

    // Only JOIN creates a Channel object: a name nobody is in is answered here.
    if (missing !== null && !(await listed(core, channel))) return missing;

    return core.links.op(channel, sid, op, names);
  },
  async dm(core, sid, { to, event }) {
    queries.touch(core, sid);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const route = core.routes.get(to, Date.now()) ?? (await core.nick(to).owner());

      if (route === null) return { ok: false };

      core.routes.set(to, route, Date.now());

      const [delivered, away] = await Promise.all([
        route.relay === core.name ? core.deliverTo(route.sid, event, to) : core.relays.getByName(route.relay).deliverTo(route.sid, event, to),
        event.command === ChatCommand.Privmsg ? queries.awayOf(core, route) : undefined,
      ]);

      if (delivered) return { ok: true, away };

      core.routes.forget(to);
    }

    return { ok: false };
  },
  async invite(core, _sid, { relay, event }) {
    return { ok: relay === core.name ? core.deliverTo(event.target, event) : await core.relays.getByName(relay).deliverTo(event.target, event) };
  },
  async channel(core, _sid, { name }) {
    const replica = core.links.replica(name);

    if (replica !== null) return replica.view();

    return (await listed(core, name)) ? core.channel(name).view() : null;
  },
  whois: (core, _sid, { name }) => core.nick(name).owner(),
  async quit(core, sid, { reason }) {
    const attachment = core.attachment(sid);

    if (attachment !== null) await quitSession(core, attachment, reason);

    return { ok: true };
  },
  counts: (core) => core.counts(),
  list: (core) => core.list(),
  away: queries.away,
  registered: queries.registered,
  who: queries.who,
  profile: queries.profile,
  whowas: queries.whowas,
  lusers: queries.lusers,
  setname: ircv3.setname,
  monitor: ircv3.monitor,
};
