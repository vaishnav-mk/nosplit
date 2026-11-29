import { defined } from "@nosplit/protocol";
import { DurableObject } from "cloudflare:workers";
import { Phase, type SwarmStats } from "../metrics/stats.ts";
import { summarize, type Summary } from "../metrics/summary.ts";
import { orders, squadsOf, type Plan, type Region } from "../plan.ts";
import type { Squad, SquadStats } from "./squad.ts";

interface RunRecord {
  readonly runId: string;
  readonly plan: Plan;
  readonly swarms: number;
  readonly squads: readonly Region[];
  readonly startAt: number;
  readonly final: Summary | null;
}

const START_DELAY_MS = 3000;

export class Conductor extends DurableObject<Env> {
  async run(plan: Plan): Promise<Summary> {
    if (this.current() !== null) await this.stop();
    const runId = crypto.randomUUID();
    const tag = Math.random().toString(36).slice(2, 6);
    // Starting thousands of swarms takes a while; give them a millisecond per bot, up to 30 s, before anyone dials.
    const startAt = Date.now() + START_DELAY_MS + Math.min(30_000, plan.bots);
    const squads = squadsOf(orders(plan, runId, tag, startAt));
    const record: RunRecord = { runId, plan, swarms: squads.reduce((n, s) => n + s.length, 0), squads: squads.map((s) => defined(s[0], "squads are never empty").region), startAt, final: null };
    this.ctx.storage.kv.put("run", record);
    const started = await Promise.allSettled(squads.map((list, i) => this.squad(record, i).start(list)));
    const failures = started.flatMap((r) => (r.status === "fulfilled" ? r.value : [{ key: `squad start:${String(r.reason)}`.slice(0, 120), n: 1 }]));

    return summarize({ runId, label: plan.label, swarms: record.swarms, startAt, now: Date.now() }, [], failures);
  }

  async status(): Promise<Summary | null> {
    const record = this.current();

    if (record === null || record.final !== null) return record?.final ?? null;

    return this.collect(record, (stub) => stub.stats());
  }

  async stop(): Promise<Summary | null> {
    const record = this.current();

    if (record === null || record.final !== null) return record?.final ?? null;

    return this.collect(record, (stub) => stub.stop());
  }

  private current(): RunRecord | null {
    return this.ctx.storage.kv.get<RunRecord>("run") ?? null;
  }

  private squad(record: RunRecord, index: number): DurableObjectStub<Squad> {
    return this.env.SQUAD.get(this.env.SQUAD.idFromName(`${record.runId}/squad/${index}`), { locationHint: defined(record.squads[index], "one region per squad") });
  }

  private async collect(record: RunRecord, ask: (stub: DurableObjectStub<Squad>) => Promise<SquadStats>): Promise<Summary> {
    const settled = await Promise.allSettled(record.squads.map((_, i) => ask(this.squad(record, i))));
    const stats: SwarmStats[] = [];
    const failures = new Map<string, number>();

    for (const result of settled) {
      const found = result.status === "fulfilled" ? result.value.failures : [{ key: `squad:${String(result.reason)}`.slice(0, 120), n: 1 }];

      if (result.status === "fulfilled") stats.push(...result.value.stats);

      for (const { key, n } of found) failures.set(key, (failures.get(key) ?? 0) + n);
    }

    const head = { runId: record.runId, label: record.plan.label, swarms: record.swarms, startAt: record.startAt, now: Date.now() };
    const summary = summarize(head, stats, [...failures].map(([key, n]) => ({ key, n })));
    const { warmupS, durationS, drainS } = record.plan;
    const overdue = head.now > record.startAt + (warmupS + durationS + drainS) * 1000 + 60_000;

    if (overdue || summary.phase === Phase.Done || summary.phase === Phase.Stopped) this.ctx.storage.kv.put("run", { ...record, final: summary });

    return summary;
  }
}
