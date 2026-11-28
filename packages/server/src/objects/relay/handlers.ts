import { fold } from "@nosplit/protocol";

import type { ChatEvent } from "../../wire/events.ts";
import type { Counts, RelayFrame, ReplyOf, RequestKind, RequestOf } from "../../wire/frames.ts";
import type { Channel } from "../channel/channel.ts";
import type { Directory } from "../directory/directory.ts";
import type { Nick } from "../nick/nick.ts";
import type { Relay } from "./relay.ts";
import type { ChannelLinks } from "./links.ts";
import type { Routes } from "./routes.ts";

export interface Attachment {
  readonly sid: string;
  readonly nick: string | null;
}

// What request handlers need from the Relay object. The object implements it over env and ctx.
export interface RelayCore {
  readonly name: string;
  readonly links: ChannelLinks;
  readonly routes: Routes;
  attachment(sid: string): Attachment | null;
  save(attachment: Attachment): void;
  deliver(sids: Iterable<string>, frame: RelayFrame): void;
  deliverTo(sid: string, event: ChatEvent): boolean;
  nick(name: string): DurableObjectStub<Nick>;
  readonly relays: DurableObjectNamespace<Relay>;
  channel(name: string): DurableObjectStub<Channel>;
  readonly directory: DurableObjectStub<Directory>;
  counts(): Promise<Counts>;
  report(): void;
}

export type Handler<K extends RequestKind> = (core: RelayCore, sid: string, body: RequestOf<K>) => Promise<ReplyOf<K>>;

export type Handlers = { readonly [K in RequestKind]: Handler<K> };

// Leaves every channel and frees the nick. Runs for QUIT and again, as a no-op, when the socket closes.
export async function quitSession(core: RelayCore, attachment: Attachment, reason: string): Promise<void> {
  const { sid, nick } = attachment;

  core.save({ sid, nick: null });

  const id = `quit:${sid}`;

  await Promise.allSettled(core.links.channelsOf(sid).map((channel) => core.links.op(channel, sid, { kind: "quit", id, reason })));

  if (nick !== null) await core.nick(nick).release(sid);
}

// One handler per request kind in wire/frames.ts RelayRequests.
export const HANDLERS: Handlers = {
  async hello(core, sid, { user, channels }) {
    core.save({ sid, nick: user?.nick ?? null });
    core.report();

    if (user === null) return { ok: true };

    for (const joined of channels) {
      const reply = await core.links.op(joined.name, sid, { kind: "attach", user, seq: joined.seq }).catch(() => null);

      for (const item of reply?.ok === true ? reply.replay : []) {
        core.deliver([sid], { t: "event", channel: joined.name, seq: item.seq, event: item.event });
      }
    }

    return { ok: true };
  },
  async nick(core, sid, { id, user, old }) {
    if (!(await core.nick(user.nick).claim({ sid, relay: core.name, user, since: Date.now() }))) return { ok: false };

    await Promise.allSettled(core.links.channelsOf(sid).map((channel) => core.links.op(channel, sid, { kind: "nick", id, user })));

    if (old !== null && fold(old) !== fold(user.nick)) {
      core.routes.forget(old);
      await core.nick(old).release(sid);
    }

    core.save({ sid, nick: user.nick });

    return { ok: true };
  },
  op: (core, sid, { channel, op }) => core.links.op(channel, sid, op),
  async dm(core, _sid, { to, event }) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const route = core.routes.get(to, Date.now()) ?? (await core.nick(to).owner());

      if (route === null) return { ok: false };

      core.routes.set(to, route, Date.now());

      const delivered = route.relay === core.name ? core.deliverTo(route.sid, event) : await core.relays.getByName(route.relay).deliverTo(route.sid, event);

      if (delivered) return { ok: true };

      core.routes.forget(to);
    }

    return { ok: false };
  },
  async channel(core, _sid, { name }) {
    return core.links.replica(name)?.view() ?? (await core.channel(name).view());
  },
  whois: (core, _sid, { name }) => core.nick(name).owner(),
  async quit(core, sid, { reason }) {
    const attachment = core.attachment(sid);

    if (attachment !== null) await quitSession(core, attachment, reason);

    return { ok: true };
  },
  counts: (core) => core.counts(),
  list: (core) => core.directory.list(),
};
