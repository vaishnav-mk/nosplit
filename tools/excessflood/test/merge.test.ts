import { parse } from "valibot";
import { describe, expect, it } from "vitest";
import { mergeByRegion } from "../src/metrics/merge.ts";
import { orders, PlanSchema, squadsOf } from "../src/plan.ts";
import { Recorder } from "../src/metrics/stats.ts";
import { summarize } from "../src/metrics/summary.ts";

function swarm(index: number, region: string, colo: string, fill: (r: Recorder) => void) {
  const r = new Recorder();
  fill(r);

  return r.snapshot({ swarm: index, swarms: 1, region, colo, phase: index === 0 ? "connecting" : "sending", bots: 2 });
}

describe("mergeByRegion", () => {
  const a = swarm(0, "weur", "CDG", (r) => {
    r.member("#a", 2);
    r.message("#a");
    r.delivered("weur>weur", 20);
    r.error("x");
  });

  const b = swarm(1, "weur", "LHR", (r) => {
    r.member("#a", 1);
    r.delivered("weur>weur", 40);
    r.error("x");
  });

  const c = swarm(2, "apac", "SIN", (r) => r.delivered("weur>apac", 200));

  it("folds swarms of a region into one entry that summarizes the same", () => {
    const merged = mergeByRegion([a, b, c]);
    expect(merged.map((s) => [s.region, s.swarms, s.colo, s.phase, s.bots])).toEqual([
      ["weur", 2, "CDG,LHR", "connecting", 4],
      ["apac", 1, "SIN", "sending", 2],
    ]);

    const head = { runId: "r", label: "t", swarms: 3, startAt: 0, now: 0 };
    const direct = summarize(head, [a, b, c], []);
    const folded = summarize(head, merged, []);
    expect(folded).toEqual(direct);
    expect(folded.swarmsUp).toBe(3);
    expect(folded.errors).toEqual([{ key: "x", n: 2 }]);
  });
});

describe("squadsOf", () => {
  it("groups swarms by region in bounded slices", () => {
    const plan = parse(PlanSchema, { label: "t", bots: 2000, botsPerSwarm: 10, regions: ["wnam", "apac"], channels: { smallSize: 10 }, rate: { small: 0 }, durationS: 1 });
    const squads = squadsOf(orders(plan, "run", "tag", 0));
    expect(squads.map((s) => [s[0]?.region, s.length])).toEqual([
      ["wnam", 50],
      ["wnam", 50],
      ["apac", 50],
      ["apac", 50],
    ]);
    expect(squads.every((s) => s.every((o) => o.region === s[0]?.region))).toBe(true);
  });
});
