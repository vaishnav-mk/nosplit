import { fold } from "@nosplit/protocol";

import type { NetworkEvent } from "../../src/wire/events.ts";
import type { NickOwner, ReplyOf, RequestKind, RequestOf } from "../../src/wire/frames.ts";
import type { ChannelOp, OpReply } from "../../src/wire/ops.ts";

type Handler<K extends RequestKind> = (sid: string, body: RequestOf<K>) => ReplyOf<K>;

export type Ircv3Handlers = { readonly [K in "setname" | "monitor"]: Handler<K> };

// Nick owners that tell MONITOR watchers when a nick comes online (registered) or goes, like Nick objects.
export class Owners extends Map<string, NickOwner> {
  readonly watchers = new Map<string, Set<string>>();
  readonly #notify: (sid: string, event: NetworkEvent) => void;

  constructor(notify: (sid: string, event: NetworkEvent) => void) {
    super();
    this.#notify = notify;
  }

  override set(key: string, owner: NickOwner): this {
    const was = this.get(key);

    super.set(key, owner);

    if (owner.registered === true && (was?.registered !== true || was.sid !== owner.sid)) this.#tell(key, owner, true);

    return this;
  }

  override delete(key: string): boolean {
    const was = this.get(key);

    if (!super.delete(key)) return false;

    if (was?.registered === true) this.#tell(key, was, false);

    return true;
  }

  #tell(key: string, owner: NickOwner, online: boolean): void {
    const event: NetworkEvent = { kind: "monitor", id: crypto.randomUUID(), at: Date.now(), sid: owner.sid, from: owner.user, online };

    for (const sid of this.watchers.get(key) ?? []) this.#notify(sid, event);
  }
}

export interface Ircv3Network {
  readonly owners: Owners;
  channelsOf(sid: string): readonly string[];
  op(channel: string, sid: string, op: ChannelOp): OpReply;
}

export function ircv3Handlers(network: Ircv3Network): Ircv3Handlers {
  const { owners } = network;

  return {
    setname: (sid, { id, user }) => {
      for (const [key, owner] of owners) if (owner.sid === sid) owners.set(key, { ...owner, user });

      for (const name of network.channelsOf(sid)) network.op(name, sid, { kind: "setname", id, user });

      return { ok: true };
    },
    monitor: (sid, { add, remove }) => {
      for (const nick of remove) owners.watchers.get(fold(nick))?.delete(sid);

      for (const nick of add) owners.watchers.set(fold(nick), (owners.watchers.get(fold(nick)) ?? new Set()).add(sid));

      const online = add.flatMap((nick) => {
        const owner = owners.get(fold(nick));

        return owner?.registered === true ? [owner.user] : [];
      });

      return { online };
    },
  };
}
