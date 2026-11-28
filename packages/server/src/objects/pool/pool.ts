import { DurableObject } from "cloudflare:workers";
import { DurabilityScheduler } from "durability";
import { DurabilityTopology, type TopologySnapshot } from "durability/experimental";

import { log } from "../../shared/log.ts";
import { REGIONS, type Region } from "../../shared/regions.ts";
import { relayGroup, relayMembers, SEED_RELAYS, topologyKey } from "../../shared/topology.ts";
import { relaysNeeded } from "./scale.ts";

// A relay's report older than this no longer counts towards users.
const STALE_MS = 120_000;

export interface RelayLoad {
  readonly relay: string;
  readonly sessions: number;
  readonly at: number;
}

export interface PoolStats {
  readonly users: number;
  readonly loads: readonly RelayLoad[];
  readonly groups: readonly TopologySnapshot[];
}

// Topology coordinator: owns the relays:<region> groups and publishes them to the TOPOLOGY KV.
export class Pool extends DurableObject<Env> {
  readonly #topology = new DurabilityTopology({
    scheduler: new DurabilityScheduler({ context: this.ctx }),
    publish: {
      write: (snapshot, encoded) => this.env.TOPOLOGY.put(topologyKey(this.env.KV_PREFIX, snapshot.group), encoded),
      delete: (group) => this.env.TOPOLOGY.delete(topologyKey(this.env.KV_PREFIX, group)),
    },
  });

  #loads(): readonly RelayLoad[] {
    return [...this.ctx.storage.kv.list<RelayLoad>({ prefix: "load:" })].map(([, load]) => load);
  }

  async report(relay: string, sessions: number): Promise<void> {
    this.ctx.storage.kv.put(`load:${relay}`, { relay, sessions, at: Date.now() } satisfies RelayLoad);

    const region = REGIONS.find((name) => relay.startsWith(`relay:${name}:`));

    if (region !== undefined) await this.#scale(region);
  }

  async #scale(region: Region): Promise<void> {
    const group = relayGroup(region);
    const current = this.#topology.snapshot(group)?.members.length ?? 0;
    const fresh = Date.now() - STALE_MS;

    const sessions = this.#loads()
      .filter((load) => load.at > fresh && load.relay.startsWith(`relay:${region}:`))
      .reduce((sum, load) => sum + load.sessions, 0);

    const needed = relaysNeeded(Math.max(current, SEED_RELAYS), sessions);

    if (needed === current) return;

    const { published } = await this.#topology.update(group, () => ({ members: relayMembers(region, needed) }));

    log("pool_scaled", { relay: group, from: current, to: needed, sessions, published });
  }

  users(): number {
    const fresh = Date.now() - STALE_MS;

    return this.#loads()
      .filter((load) => load.at > fresh)
      .reduce((sum, load) => sum + load.sessions, 0);
  }

  stats(): PoolStats {
    const groups = REGIONS.flatMap((region) => this.#topology.snapshot(relayGroup(region)) ?? []);

    return { users: this.users(), loads: this.#loads(), groups };
  }

  override async alarm(info?: AlarmInvocationInfo): Promise<void> {
    log("pool_alarm", { retry: info?.isRetry ?? false });
    await this.#topology.alarm(info);
  }
}
