import { fold } from "@nosplit/protocol";

import { applyOp } from "../../src/objects/channel/ops/index.ts";
import { Replica } from "../../src/objects/relay/channels/replica.ts";
import type { ServerInfo } from "../../src/session/core/context.ts";
import type { Link, LinkEvents } from "../../src/session/uplink/link.ts";
import { Session } from "../../src/session/core/session.ts";
import { MemoryTransport } from "../../src/transport/memory.ts";
import type { ChannelOp, OpReply } from "../../src/wire/ops.ts";
import type { ReplyOf, RequestKind, RequestOf } from "../../src/wire/frames.ts";
import { MemoryStore } from "./memory-store.ts";
import { accountHandlers } from "./accounts.ts";
import { ircv3Handlers, Owners } from "./ircv3.ts";
import { queryHandlers, released } from "./queries.ts";

export const SERVER: ServerInfo = { name: "irc.test", network: "testnet", version: "test-0", created: "today" };

export interface TestClient {
  readonly sid: string;
  readonly transport: MemoryTransport;
  readonly session: Session;
  readonly done: Promise<void>;
}

type Handler<K extends RequestKind> = (sid: string, body: RequestOf<K>) => ReplyOf<K> | Promise<ReplyOf<K>>;

type Handlers = { readonly [K in RequestKind]: Handler<K> };

// Stands in for relays, nick objects and channel objects in one process: real channel ops, real sessions.
export class TestNetwork {
  readonly #links = new Map<string, LinkEvents>();
  readonly #owners = new Owners((sid, event) => this.#links.get(sid)?.event({ t: "event", channel: null, seq: 0, event }));
  readonly #channels = new Map<string, MemoryStore>();
  readonly #replicas = new Map<string, Replica>();
  #ids = 0;

  readonly #queries = {
    owners: this.#owners,
    whowas: new Map(),
    channelsOf: (sid: string) => this.#channelsOf(sid),
    store: (name: string) => this.#store(name),
    op: (channel: string, sid: string, op: ChannelOp) => this.#op(channel, sid, op),
  };

  readonly #handlers: Handlers = {
    hello: () => ({ ok: true }),
    nick: (sid, { id, user, old }) => {
      const owner = this.#owners.get(fold(user.nick));

      if (owner !== undefined && owner.sid !== sid) return { ok: false };

      // Like the relay, carry the session's registration over to its new nick.
      const registered = [...this.#owners.values()].some((existing) => existing.sid === sid && existing.registered === true) || undefined;

      this.#owners.set(fold(user.nick), { sid, relay: "test", user, since: 0, registered });

      for (const name of this.#channelsOf(sid)) this.#op(name, sid, { kind: "nick", id, user });

      const previous = old === null || fold(old) === fold(user.nick) ? undefined : this.#owners.get(fold(old));

      if (previous !== undefined) released(this.#queries, previous);

      if (old !== null && fold(old) !== fold(user.nick)) this.#owners.delete(fold(old));

      return { ok: true };
    },
    op: (sid, { channel, op }) => this.#op(channel, sid, op),
    channel: (_sid, { name }) => {
      const store = this.#store(name);
      const topic = store.setting("topic");

      const modes = store.setting("modes") ?? "";

      return { name: store.setting("name") ?? name, seq: store.seq(), topic: topic === null ? null : JSON.parse(topic), members: store.members(), modes };
    },
    dm: (_sid, { to, event }) => {
      const owner = this.#owners.get(fold(to));

      if (owner === undefined) return { ok: false };

      this.#links.get(owner.sid)?.event({ t: "event", channel: null, seq: 0, event });

      return { ok: true, away: owner.user.away };
    },
    invite: (_sid, { event }) => {
      this.#links.get(event.target)?.event({ t: "event", channel: null, seq: 0, event });

      return { ok: true };
    },
    whois: (_sid, { name }) => this.#owners.get(fold(name)) ?? null,
    quit: (sid, { reason }) => {
      for (const name of this.#channelsOf(sid)) this.#op(name, sid, { kind: "quit", id: `quit:${sid}`, reason });

      for (const [nick, owner] of this.#owners) {
        if (owner.sid !== sid) continue;

        released(this.#queries, owner);
        this.#owners.delete(nick);
      }

      return { ok: true };
    },
    counts: () => ({ users: this.#owners.size, channels: this.#channels.values().filter((store) => store.count() > 0).toArray().length }),
    list: () =>
      [...this.#channels.values()].flatMap((store) =>
        store.count() === 0 ? [] : [{ name: store.setting("name") ?? "", users: store.count(), topic: "", secret: /[sp]/.test(store.setting("modes") ?? "") }],
      ),
    ...queryHandlers(this.#queries),
    ...ircv3Handlers({ owners: this.#owners, channelsOf: (sid) => this.#channelsOf(sid), op: (channel, sid, op) => this.#op(channel, sid, op) }),
    ...accountHandlers({ owners: this.#owners, links: this.#links, channelsOf: (sid) => this.#channelsOf(sid), op: (channel, sid, op) => this.#op(channel, sid, op) }),
  };

  connect(secure = false): TestClient {
    this.#ids += 1;

    const sid = `sid${this.#ids}`;
    const transport = new MemoryTransport();

    transport.secure = secure;

    const link: Link = {
      request: (kind, body) => {
        // SAFETY: #handlers maps every kind to the handler for exactly that kind's body and reply.
        const handler = this.#handlers[kind] as Handler<RequestKind>;

        // SAFETY: the handler for `kind` returns (or resolves to) that kind's reply.
        return Promise.resolve(handler(sid, body)) as Promise<ReplyOf<typeof kind>>;
      },
      close: () => this.#links.delete(sid),
    };

    const session = new Session(transport, {
      sid,
      host: "cloaked.test",
      server: SERVER,
      connect: (events) => {
        this.#links.set(sid, events);

        return Promise.resolve(link);
      },
    });

    return { sid, transport, session, done: session.run() };
  }

  #store(name: string): MemoryStore {
    const existing = this.#channels.get(fold(name));

    if (existing !== undefined) return existing;

    const store = new MemoryStore();

    this.#channels.set(fold(name), store);

    return store;
  }

  #channelsOf(sid: string): readonly string[] {
    return this.#channels
      .entries()
      .filter(([, store]) => store.member(sid) !== null)
      .map(([name]) => name)
      .toArray();
  }

  // Applies an op like a channel object, and delivers its events through one relay replica, like a relay would.
  #op(channel: string, sid: string, op: ChannelOp): OpReply {
    const store = this.#store(channel);
    const replica = this.#replicas.get(fold(channel)) ?? new Replica({ name: channel, seq: store.seq(), topic: null, members: store.members() }, "test");

    this.#replicas.set(fold(channel), replica);
    this.#ids += 1;

    const { items, reply } = applyOp({ store, now: Date.now(), folded: fold(channel), id: `event${this.#ids}` }, { sid, relay: "test", op });

    for (const item of items) {
      for (const target of replica.apply(item)) this.#links.get(target)?.event({ t: "event", channel, seq: item.seq, event: item.event });
    }

    return reply;
  }
}

// Lets queued lines and their async handlers run.
export async function settle(): Promise<void> {
  for (let round = 0; round < 10; round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

export async function register(client: TestClient, nick: string, caps: readonly string[] = []): Promise<void> {
  if (caps.length > 0) client.transport.input("CAP LS 302", `CAP REQ :${caps.join(" ")}`);

  client.transport.input(`NICK ${nick}`, `USER ${nick} 0 * :${nick} real`, "CAP END");
  await settle();
  client.transport.take();
}
