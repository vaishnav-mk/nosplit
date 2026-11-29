import { defined } from "@nosplit/protocol";
import { DurableObject } from "cloudflare:workers";
import { mergeByRegion } from "../metrics/merge.ts";
import type { Counts, SwarmStats } from "../metrics/stats.ts";
import type { Region, SwarmOrder } from "../plan.ts";
import type { Swarm } from "./swarm.ts";

export interface SquadStats {
  readonly stats: readonly SwarmStats[];
  readonly failures: Counts;
}

interface Roster {
  readonly runId: string;
  readonly region: Region;
  readonly swarms: readonly number[];
}

type Ask = (stub: DurableObjectStub<Swarm>) => Promise<SwarmStats>;

function tally(results: readonly PromiseSettledResult<unknown>[], prefix: string): Counts {
  const failures = new Map<string, number>();

  for (const result of results) {
    if (result.status === "fulfilled") continue;
    const key = `${prefix}:${String(result.reason)}`.slice(0, 120);
    failures.set(key, (failures.get(key) ?? 0) + 1);
  }

  return [...failures].map(([key, n]) => ({ key, n }));
}

// A slice of one region's swarms. The conductor talks to squads, squads to swarms, so a status poll is
// two levels of bounded fan-out and each reply is one merged SwarmStats per region.
export class Squad extends DurableObject<Env> {
  async start(orders: readonly SwarmOrder[]): Promise<Counts> {
    const first = defined(orders[0], "the conductor never starts an empty squad");
    const roster: Roster = { runId: first.runId, region: first.region, swarms: orders.map((o) => o.swarm) };
    this.ctx.storage.kv.put("roster", roster);

    return tally(await Promise.allSettled(orders.map((o) => this.swarm(roster, o.swarm).start(o))), "swarm start");
  }

  stats(): Promise<SquadStats> {
    return this.collect((stub) => stub.stats());
  }

  stop(): Promise<SquadStats> {
    return this.collect((stub) => stub.stop());
  }

  private swarm(roster: Roster, index: number): DurableObjectStub<Swarm> {
    return this.env.SWARM.get(this.env.SWARM.idFromName(`${roster.runId}/${index}`), { locationHint: roster.region });
  }

  private async collect(ask: Ask): Promise<SquadStats> {
    const roster = this.ctx.storage.kv.get<Roster>("roster");

    if (roster === undefined) return { stats: [], failures: [{ key: "squad:lost state", n: 1 }] };
    const settled = await Promise.allSettled(roster.swarms.map((i) => ask(this.swarm(roster, i))));
    const stats: SwarmStats[] = [];
    let lost = 0;

    for (const result of settled) {
      if (result.status === "fulfilled" && result.value.swarm >= 0) stats.push(result.value);
      else if (result.status === "fulfilled") lost++;
    }

    const failures = [...tally(settled, "swarm"), ...(lost > 0 ? [{ key: "swarm:lost state", n: lost }] : [])];

    return { stats: mergeByRegion(stats), failures };
  }
}
