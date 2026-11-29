import { DurableObject } from "cloudflare:workers";
import { DurabilityScheduler } from "durability";
import { DurabilityTopology, type TopologySnapshot } from "durability/experimental";
import * as v from "valibot";

import { Invalid, valid } from "../../shared/decode.ts";
import { log } from "../../shared/log.ts";
import { REGIONS, type Region } from "../../shared/topology/regions.ts";
import { MemberState, relayGroup, topologyKey } from "../../shared/topology/topology.ts";
import { planRelays } from "./scale.ts";

// A relay's report older than this no longer counts towards users.
const STALE_MS = 120_000;

const RelayLoadSchema = v.object({ relay: v.string(), sessions: v.number(), at: v.number() });

export type RelayLoad = v.InferOutput<typeof RelayLoadSchema>;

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

  // A report other code stored that fails its schema is skipped, logged; the relay's next report replaces it.
  #loads(): readonly RelayLoad[] {
    return [...this.ctx.storage.kv.list({ prefix: "load:" })].flatMap(([key, load]) => (valid(RelayLoadSchema, load, Invalid.Row, { key }) ? [load] : []));
  }

  async report(relay: string, sessions: number): Promise<void> {
    this.ctx.storage.kv.put(`load:${relay}`, { relay, sessions, at: Date.now() } satisfies RelayLoad);

    const region = REGIONS.find((name) => relay.startsWith(`relay:${name}:`));

    if (region !== undefined) await this.#scale(region);
  }

  async #scale(region: Region): Promise<void> {
    const group = relayGroup(region);
    const current = this.#topology.snapshot(group)?.members ?? [];
    const fresh = Date.now() - STALE_MS;
    const loads = new Map(this.#loads().flatMap((load) => (load.at > fresh && load.relay.startsWith(`relay:${region}:`) ? [[load.relay, load.sessions] as const] : [])));
    const members = planRelays(region, current.length, loads);
    const states = new Map(current.map((member) => [member.id, member.state]));
    const unchanged = members.length === current.length && members.every((member) => states.get(member.id) === member.state);

    if (unchanged) return;

    const { published } = await this.#topology.update(group, () => ({ members }));
    const draining = members.filter((member) => member.state === MemberState.Draining).length;

    log("pool_scaled", { relay: group, from: current.length, to: members.length, draining, sessions: loads.values().reduce((a, b) => a + b, 0), published });
  }

  // Relays with a fresh report, for WALLOPS: every relay that has sessions reports within STALE_MS.
  relays(): readonly string[] {
    const fresh = Date.now() - STALE_MS;

    return this.#loads().flatMap((load) => (load.at > fresh && load.sessions > 0 ? [load.relay] : []));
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
