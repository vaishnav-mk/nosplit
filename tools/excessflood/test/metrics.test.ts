import { describe, expect, it } from "vitest";
import { histogram, mergeWire, quantiles, record, toWire } from "../src/metrics/histogram.ts";
import { Recorder, type SwarmStats } from "../src/metrics/stats.ts";
import { summarize } from "../src/metrics/summary.ts";
import { judge } from "../src/metrics/table.ts";

describe("histogram", () => {
  it("reports quantiles within 5%", () => {
    const h = histogram();

    for (let ms = 1; ms <= 1000; ms++) record(h, ms);
    const q = quantiles(h);
    expect(q.n).toBe(1000);
    expect(q.max).toBe(1000);
    expect(Math.abs(q.p50 - 500) / 500).toBeLessThan(0.05);
    expect(Math.abs(q.p99 - 990) / 990).toBeLessThan(0.05);
  });

  it("merges wire forms losslessly", () => {
    const a = histogram();
    const b = histogram();

    for (let i = 0; i < 100; i++) record(a, 10);

    for (let i = 0; i < 100; i++) record(b, 1000);
    const merged = histogram();
    mergeWire(merged, toWire(a));
    mergeWire(merged, toWire(b));
    expect(quantiles(merged)).toEqual({ n: 200, p50: 10, p90: 1000, p99: 1000, max: 1000 });
  });

  it("counts sub-millisecond and negative skew as zero", () => {
    const h = histogram();
    record(h, -3);
    record(h, 0.4);
    expect(quantiles(h)).toEqual({ n: 2, p50: 0, p90: 0, p99: 0, max: 0 });
  });
});

function swarm(index: number, region: string, fill: (r: Recorder) => void): SwarmStats {
  const r = new Recorder();
  fill(r);

  return r.snapshot({ swarm: index, swarms: 1, region, colo: "XXX", phase: "sending", bots: 2 });
}

describe("summarize", () => {
  const head = { runId: "run", label: "t", swarms: 2, startAt: 0, now: 5000 };

  it("computes expected deliveries from joined members per channel", () => {
    const a = swarm(0, "weur", (r) => {
      r.member("#a", 1);
      r.member("#a", 1);
      r.message("#a");
      r.message("#a");
      r.delivered("weur>weur", 20);
      r.delivered("weur>weur", 20);
    });

    const b = swarm(1, "apac", (r) => {
      r.member("#a", 1);
      r.delivered("weur>apac", 200);
      r.error("numeric:404 Cannot send");
    });

    const s = summarize(head, [a, b], []);
    expect(s.expected).toBe(4);
    expect(s.received).toBe(3);
    expect(s.loss).toBeCloseTo(0.25);
    expect(s.errorRate).toBeCloseTo(0.25);
    expect(s.pairs.map((p) => p.pair)).toEqual(["weur>apac", "weur>weur"]);
    expect(s.regions.map((r) => r.region)).toEqual(["apac", "weur"]);
    expect(s.elapsedS).toBe(5);
  });

  it("keeps every drop in disconnects but not reconnected ones in the error rate", () => {
    const a = swarm(0, "enam", (r) => {
      r.disconnect("close:1006 IAD");
      r.disconnect("close:1006 IAD");
      r.reconnected++;
      r.drop({ at: 1, openMs: 2, swarm: 0, colo: "IAD", isolate: "i" });
    });

    const s = summarize(head, [a], []);
    expect(s.disconnects).toEqual([{ key: "close:1006 IAD", n: 2 }]);
    expect(s.reconnected).toBe(1);
    expect(s.errorRate).toBeCloseTo(0.5);
    expect(s.drops).toHaveLength(1);
  });

  it("takes the least advanced phase and counts swarm failures as errors", () => {
    const done = { ...swarm(0, "weur", () => undefined), phase: "done" as const };
    const s = summarize(head, [done], [{ key: "swarm:lost", n: 1 }]);
    expect(s.phase).toBe("done");
    expect(s.errors).toEqual([{ key: "swarm:lost", n: 1 }]);
    expect(summarize(head, [], []).phase).toBe("connecting");
  });

  it("expects one delivery per DM", () => {
    const s = summarize(head, [swarm(0, "weur", (r) => [r.message("@dm"), r.message("@dm"), r.delivered("weur>weur", 5)])], []);
    expect([s.expected, s.received]).toEqual([2, 1]);
  });

  it("caps distinct error reasons", () => {
    const r = new Recorder();

    for (let i = 0; i < 100; i++) r.error(`reason ${i}`);
    expect(r.errors.size).toBe(41);
    expect(r.errors.get("other")).toBe(60);
  });

  it("judges against ramp thresholds", () => {
    const s = summarize(head, [swarm(0, "weur", (r) => r.error("x"))], []);
    const verdict = judge(s, { start: 1, step: 1, max: 1, maxErrorRate: 0.1, maxP99Ms: 100, maxLoss: 0.01 });
    expect(verdict.pass).toBe(false);
    expect(verdict.reasons[0]).toMatch(/error rate/);
  });
});
