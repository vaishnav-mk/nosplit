import { DurableObject } from "cloudflare:workers";
import { orders, type Plan, type Region } from "./plan.ts";
import type { SwarmStats } from "./stats.ts";
import type { Swarm } from "./swarm.ts";
import { summarize, type Summary } from "./summary.ts";

interface RunRecord {
  readonly runId: string;
  readonly plan: Plan;
  readonly regions: readonly Region[];
  readonly startAt: number;
  readonly final: Summary | null;
}

const START_DELAY_MS = 3000;

export class Conductor extends DurableObject<Env> {
  async run(plan: Plan): Promise<Summary> {
    if (this.current() !== null) await this.stop();
    const runId = crypto.randomUUID();
    const tag = Math.random().toString(36).slice(2, 6);
    const startAt = Date.now() + START_DELAY_MS;
    const list = orders(plan, runId, tag, startAt);
    const record: RunRecord = { runId, plan, regions: list.map((o) => o.region), startAt, final: null };
    this.ctx.storage.kv.put("run", record);
    const started = await Promise.allSettled(list.map((o) => this.swarm(record, o.swarm).start(o)));
    const failures = new Map<string, number>();

    for (const result of started) {
      if (result.status === "fulfilled") continue;
      const key = `swarm start:${String(result.reason)}`.slice(0, 120);
      failures.set(key, (failures.get(key) ?? 0) + 1);
    }

    return summarize({ runId, label: plan.label, swarms: list.length, startAt, now: Date.now() }, [], [...failures].map(([key, n]) => ({ key, n })));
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

  private swarm(record: RunRecord, index: number): DurableObjectStub<Swarm> {
    const id = this.env.SWARM.idFromName(`${record.runId}/${index}`);

    return this.env.SWARM.get(id, { locationHint: record.regions[index] ?? "wnam" });
  }

  private async collect(record: RunRecord, ask: (stub: DurableObjectStub<Swarm>) => Promise<SwarmStats>): Promise<Summary> {
    const settled = await Promise.allSettled(record.regions.map((_, i) => ask(this.swarm(record, i))));
    const stats: SwarmStats[] = [];
    const failures = new Map<string, number>();

    for (const result of settled) {
      if (result.status === "fulfilled" && result.value.swarm >= 0) stats.push(result.value);
      const reason = result.status === "rejected" ? `swarm:${String(result.reason)}`.slice(0, 120) : result.value.swarm < 0 ? "swarm:lost state" : null;

      if (reason !== null) failures.set(reason, (failures.get(reason) ?? 0) + 1);
    }

    const head = { runId: record.runId, label: record.plan.label, swarms: record.regions.length, startAt: record.startAt, now: Date.now() };
    const summary = summarize(head, stats, [...failures].map(([key, n]) => ({ key, n })));
    const { warmupS, durationS, drainS } = record.plan;
    const overdue = head.now > record.startAt + (warmupS + durationS + drainS) * 1000 + 60_000;

    if (overdue || summary.phase === "done" || summary.phase === "stopped") this.ctx.storage.kv.put("run", { ...record, final: summary });

    return summary;
  }
}
