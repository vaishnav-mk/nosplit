import * as v from "valibot";

import { Invalid, valid } from "../../shared/decode.ts";
import { log } from "../../shared/log.ts";
import { redial } from "../../shared/net/version.ts";
import { EventKind, type User } from "../../wire/events.ts";
import type { MonitorEvent } from "../../wire/ircv3.ts";
import type { Relay } from "../relay/relay.ts";

const PREFIX = "watch:";

export interface WatchHost {
  readonly storage: DurableObjectStorage;
  readonly relays: DurableObjectNamespace<Relay>;
  readonly nick: string;
}

// MONITOR watchers of one nick, kept in its Nick object as watch:<sid> -> relay. A change costs one RPC per
// watching relay, however many sessions watch.
export class Watchers {
  readonly #host: WatchHost;

  constructor(host: WatchHost) {
    this.#host = host;
  }

  add(sid: string, relay: string): void {
    this.#host.storage.kv.put(`${PREFIX}${sid}`, relay);
  }

  remove(sid: string): void {
    this.#host.storage.kv.delete(`${PREFIX}${sid}`);
  }

  // Tells each watcher that `user` (session `sid`) came online or went offline. Watchers whose relay no
  // longer has their session are dropped; a session caught mid-reattach watches again in its hello.
  // A relay mid-restart gets two more tries; a repeated notice has the same event id, and sessions dedupe by it.
  async notify(user: User, sid: string, online: boolean): Promise<void> {
    const { storage, relays, nick } = this.#host;
    const byRelay = new Map<string, string[]>();

    for (const [key, relay] of storage.kv.list({ prefix: PREFIX })) {
      if (valid(v.string(), relay, Invalid.Row, { nick, key })) byRelay.set(relay, [...(byRelay.get(relay) ?? []), key.slice(PREFIX.length)]);
    }

    const event: MonitorEvent = { kind: EventKind.Monitor, id: crypto.randomUUID(), at: Date.now(), sid, from: user, online };

    await Promise.all(
      byRelay.entries().map(async ([relay, sids]) => {
        const gone = await redial(() => relays.getByName(relay).notify(sids, event)).catch((error: Error) => {
            log("monitor_notify_failed", { nick, relay, error: error.message });

            return [];
          });

        for (const watcher of gone) this.remove(watcher);
      }),
    );
  }
}
