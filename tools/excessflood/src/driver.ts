import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as v from "valibot";
import { Phase } from "./metrics/stats.ts";
import type { Summary } from "./metrics/summary.ts";
import { judge, live, markdown, type Verdict } from "./metrics/table.ts";
import { PlanSchema, stepPlans, Target } from "./plan.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { values, positionals } = parseArgs({ allowPositionals: true, options: { url: { type: "string" }, poll: { type: "string", default: "3" } } });
const dotVars = join(root, ".dev.vars");
const token = process.env.FLOOD_TOKEN ?? (existsSync(dotVars) ? /FLOOD_TOKEN=(\S+)/.exec(readFileSync(dotVars, "utf8"))?.[1] : undefined);
const base = values.url ?? process.env.FLOOD_URL ?? "https://excessflood.wishee.workers.dev";
const planPath = positionals[0];

if (planPath === undefined || token === undefined) {
  console.error("usage: FLOOD_TOKEN=... node tools/excessflood/src/driver.ts <plan.json> [--url https://...] [--poll seconds]");
  process.exit(2);
}

const plan = v.parse(PlanSchema, JSON.parse(readFileSync(planPath, "utf8")));

if (plan.target === Target.Nosplit) console.warn(`\x1b[1;31mWARNING: ${plan.label} load-tests PRODUCTION (target "nosplit"), ${plan.ramp?.max ?? plan.bots} bots.\x1b[0m`);
else console.log(`target ${plan.target} via ${plan.via}`);

async function call(method: "GET" | "POST", path: string, body?: string): Promise<Summary | null> {
  const init: RequestInit = { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } };

  if (body !== undefined) init.body = body;
  const res = await fetch(`${base}${path}`, init);

  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);

  // SAFETY: the excessflood Worker in this directory returns Summary | null from every endpoint.
  return (await res.json()) as Summary | null;
}

const steps: Summary[] = [];
const verdicts: Verdict[] = [];

function save(): void {
  const dir = join(root, "results");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${plan.label}.json`), `${JSON.stringify({ plan, steps, verdicts }, null, 2)}\n`);
  writeFileSync(join(dir, `${plan.label}.md`), markdown(plan.label, steps, verdicts));
  console.log(`wrote results/${plan.label}.json and .md`);
}

process.on("SIGINT", () => {
  console.log("\nstopping...");
  void call("POST", "/stop").then((s) => {
    if (s !== null) steps.push(s);
    save();
    process.exit(130);
  });
});

for (const step of stepPlans(plan)) {
  const started = await call("POST", "/run", JSON.stringify(step));
  const runId = started?.runId ?? "";
  const deadline = Date.now() + (step.warmupS + step.durationS + step.drainS + 90) * 1000;
  let summary = started;

  while (summary === null || summary.runId !== runId || (summary.phase !== Phase.Done && summary.phase !== Phase.Stopped)) {
    await new Promise((resolve) => setTimeout(resolve, Number(values.poll) * 1000));
    summary = Date.now() > deadline ? await call("POST", "/stop") : await call("GET", "/status");

    if (summary !== null) console.log(`${process.stdout.isTTY ? "\x1b[H\x1b[2J" : "\n"}${live(summary)}`);
  }

  const verdict = plan.ramp === undefined ? { pass: true, reasons: [] } : judge(summary, plan.ramp);
  steps.push(summary);
  verdicts.push(verdict);
  console.log(`step ${step.bots} bots: ${verdict.pass ? "pass" : `fail (${verdict.reasons.join("; ")})`}`);

  if (!verdict.pass) break;
}

save();
