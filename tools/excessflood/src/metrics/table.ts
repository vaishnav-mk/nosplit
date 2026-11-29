import type { Ramp } from "../plan.ts";
import type { Quantiles } from "./histogram.ts";
import { Timing } from "./stats.ts";
import type { Summary } from "./summary.ts";

export interface Verdict {
  readonly pass: boolean;
  readonly reasons: readonly string[];
}

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

// Raw unexpected closes, reconnected or not; Summary.drops is a capped sample.
const dropped = (s: Summary) => s.disconnects.reduce((n, c) => n + c.n, 0);
const q = (x: Quantiles) => `${x.p50}/${x.p90}/${x.p99}/${x.max}`;

export function judge(summary: Summary, ramp: Ramp): Verdict {
  const reasons: string[] = [];

  if (summary.errorRate > ramp.maxErrorRate) reasons.push(`error rate ${pct(summary.errorRate)} > ${pct(ramp.maxErrorRate)}`);

  if (summary.latency.p99 > ramp.maxP99Ms) reasons.push(`p99 ${summary.latency.p99}ms > ${ramp.maxP99Ms}ms`);

  if (summary.loss > ramp.maxLoss) reasons.push(`loss ${pct(summary.loss)} > ${pct(ramp.maxLoss)}`);

  return { pass: reasons.length === 0, reasons };
}

function grid(rows: readonly (readonly string[])[]): string {
  const widths = rows[0]?.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? "").length))) ?? [];

  return rows.map((r) => r.map((cell, i) => cell.padStart(widths[i] ?? 0)).join("  ")).join("\n");
}

export function live(s: Summary): string {
  const head = `${s.label} ${s.runId.slice(0, 8)}  ${s.phase}  t=${s.elapsedS}s  swarms ${s.swarmsUp}/${s.swarms}`;

  const regions = grid([
    ["region", "colos", "bots", "open", "reg", "joined", "sent", "recv"],
    ...s.regions.map((r) => [r.region, r.colos, ...[r.bots, r.open, r.registered, r.joined, r.sent, r.received].map(String)]),
    ["total", "", ...[s.bots, s.open, s.registered, s.joined, s.sent, s.received].map(String)],
  ]);

  const timings = s.timings.map((t) => `${t.kind} ${q(t)}`).join("  ");
  const faults = [...s.errors, ...s.disconnects].slice(0, 5).map((c) => `  ${c.n} x ${c.key}`).join("\n");

  return [
    head,
    regions,
    `latency ms p50/p90/p99/max ${q(s.latency)} (n=${s.latency.n})  loss ${pct(s.loss)}  errors ${pct(s.errorRate)}  drops ${dropped(s)} reconnected ${s.reconnected}  presence lines ${s.presence}`,
    timings,
    faults,
  ].join("\n");
}

export function markdown(label: string, steps: readonly Summary[], verdicts: readonly Verdict[]): string {
  const lines = [
    `# excessflood ${label}`,
    "",
    "| bots | joined | sent | received | expected | loss | errors | drops | reconnected | p50 | p90 | p99 | max | verdict |",
    "|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|",
  ];

  steps.forEach((s, i) => {
    const l = s.latency;
    const verdict = verdicts[i]?.pass === false ? `fail: ${verdicts[i]?.reasons.join("; ")}` : "pass";
    lines.push(`| ${s.bots} | ${s.joined} | ${s.sent} | ${s.received} | ${s.expected} | ${pct(s.loss)} | ${pct(s.errorRate)} | ${dropped(s)} | ${s.reconnected} | ${l.p50} | ${l.p90} | ${l.p99} | ${l.max} | ${verdict} |`);
  });

  const last = steps.at(-1);

  if (last === undefined) return lines.join("\n");
  lines.push("", `## Last step: ${last.bots} bots`, "", "| pair | n | p50 | p90 | p99 | max |", "|---|---:|---:|---:|---:|---:|");

  for (const p of last.pairs) lines.push(`| ${p.pair} | ${p.n} | ${p.p50} | ${p.p90} | ${p.p99} | ${p.max} |`);
  lines.push("", "| timing | n | p50 | p90 | p99 | max |", "|---|---:|---:|---:|---:|---:|");

  for (const t of last.timings) lines.push(`| ${t.kind} | ${t.n} | ${t.p50} | ${t.p90} | ${t.p99} | ${t.max} |`);
  lines.push("", "| region | timing | n | p50 | p90 | p99 | max |", "|---|---|---:|---:|---:|---:|---:|");

  for (const t of last.regionTimings) {
    if (t.kind === Timing.Register || t.kind === Timing.Join) lines.push(`| ${t.region} | ${t.kind} | ${t.n} | ${t.p50} | ${t.p90} | ${t.p99} | ${t.max} |`);
  }

  lines.push("", "| fault | count |", "|---|---:|");

  for (const c of [...last.errors, ...last.disconnects]) lines.push(`| ${c.key.replaceAll("|", "/")} | ${c.n} |`);

  return `${lines.join("\n")}\n`;
}
