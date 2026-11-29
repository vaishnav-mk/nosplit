import { fold } from "@nosplit/protocol";

import { matchesWho } from "../../src/objects/directory/match.ts";
import type { NickOwner, ReplyOf, RequestKind, RequestOf } from "../../src/wire/frames.ts";
import type { ChannelOp, OpReply } from "../../src/wire/ops.ts";
import type { WhowasEntry } from "../../src/wire/queries.ts";
import type { MemoryStore } from "./memory-store.ts";

// What the query stand-ins need from TestNetwork.
export interface QueryNetwork {
  readonly owners: Map<string, NickOwner>;
  readonly whowas: Map<string, WhowasEntry[]>;
  channelsOf(sid: string): readonly string[];
  store(name: string): MemoryStore;
  op(channel: string, sid: string, op: ChannelOp): OpReply;
}

type Handler<K extends RequestKind> = (sid: string, body: RequestOf<K>) => ReplyOf<K>;

type QueryKind = "away" | "registered" | "who" | "profile" | "whowas" | "lusers";

export type QueryHandlers = { readonly [K in QueryKind]: Handler<K> };

// Records a released nick for WHOWAS, newest first.
export function released(network: QueryNetwork, owner: NickOwner): void {
  const key = fold(owner.user.nick);

  network.whowas.set(key, [{ user: owner.user, at: 0 }, ...(network.whowas.get(key) ?? [])]);
}

function update(network: QueryNetwork, sid: string, change: Partial<NickOwner>): void {
  for (const [key, owner] of network.owners) if (owner.sid === sid) network.owners.set(key, { ...owner, ...change });
}

export function queryHandlers(network: QueryNetwork): QueryHandlers {
  return {
    away: (sid, { id, user }) => {
      update(network, sid, { user });

      for (const name of network.channelsOf(sid)) network.op(name, sid, { kind: "away", id, user });

      return { ok: true };
    },
    registered: (sid, { user }) => {
      update(network, sid, { user, registered: true });

      return { ok: true };
    },
    who: (_sid, { mask }) => [...network.owners.values()].filter((owner) => owner.registered === true && matchesWho(mask, owner.user)),
    profile: (_sid, { name }) => {
      const owner = network.owners.get(fold(name));

      if (owner === undefined) return null;

      const channels = network.channelsOf(owner.sid).map((folded) => {
        const store = network.store(folded);

        return { name: store.setting("name") ?? folded, modes: store.member(owner.sid)?.modes ?? "", channelModes: store.setting("modes") ?? "" };
      });

      return { owner, channels, signon: 1000, active: Date.now() };
    },
    whowas: (_sid, { name }) => network.whowas.get(fold(name)) ?? [],
    lusers: () => {
      const registered = [...network.owners.values()].filter((owner) => owner.registered === true);
      const users = registered.length;
      const holding = (mode: string) => registered.filter((owner) => owner.user.modes?.includes(mode) === true).length;

      return { users, invisible: holding("i"), unregistered: network.owners.size - users, opers: holding("o"), channels: 0, max: users };
    },
  };
}
