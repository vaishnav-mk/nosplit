import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { scenarios as handWritten } from "../scenarios/basic.ts";
import { loadAllowlist } from "./allowlist.ts";
import { compareClient } from "./compare.ts";
import type { DiffRecord } from "./compare.ts";
import { generateScenario } from "./generate.ts";
import { normaliseTranscript } from "./normalise.ts";
import { groupRecords, renderReport } from "./report.ts";
import { runScenario } from "./run.ts";
import type { RunConfig, Scenario, Target } from "./types.ts";

const usage = "usage: node tools/differ/src/main.ts --a host:port --b host:port --label L [--scenarios a,b|none] [--random N] [--seed S] [--length 20] [--settle 150] [--timeout 5000] [--jobs 4]";

const { values } = parseArgs({
  options: {
    a: { type: "string", default: "" },
    b: { type: "string", default: "" },
    label: { type: "string", default: "" },
    scenarios: { type: "string", default: "all" },
    random: { type: "string", default: "0" },
    seed: { type: "string", default: "1" },
    length: { type: "string", default: "20" },
    settle: { type: "string", default: "150" },
    timeout: { type: "string", default: "5000" },
    jobs: { type: "string", default: "4" },
    allowlist: { type: "string", default: join(import.meta.dirname, "..", "allowlist.json") },
  },
});

const toTarget = (value: string): Target | null => {
  const match = /^(?<host>.+):(?<port>\d+)$/u.exec(value);

  return match?.groups === undefined ? null : { host: match.groups["host"] ?? "", port: Number(match.groups["port"]) };
};

const expected = toTarget(values.a);
const got = toTarget(values.b);

if (expected === null || got === null || !/^[\w.-]+$/u.test(values.label)) {
  console.error(usage);
  process.exit(2);
}

const rules = loadAllowlist(values.allowlist);
const runId = Math.random().toString(36).slice(2, 6);
const seed = Number(values.seed);
const factories = values.scenarios === "all" ? handWritten : handWritten.filter((factory) => values.scenarios.split(",").includes(factory((base) => base).name));

// Each scenario gets its own suffix: servers keep state between runs and scenarios run concurrently.
const scenarios: Scenario[] = [
  ...factories.map((factory, i) => factory((base) => `${base}z${runId}${i}`)),
  ...Array.from({ length: Number(values.random) }, (_, i) => generateScenario(seed + i, (base) => `${base}z${runId}r${i}`, Number(values.length))),
];

const config = (target: Target): RunConfig => ({ target, settleMs: Number(values.settle), timeoutMs: Number(values.timeout) });
const out = join(import.meta.dirname, "..", "results", values.label);
const records: DiffRecord[] = [];
const failures: string[] = [];
const started = Date.now();
let clients = 0;
let next = 0;

mkdirSync(join(out, "transcripts"), { recursive: true });

const worker = async (): Promise<void> => {
  for (let scenario = scenarios[next++]; scenario !== undefined; scenario = scenarios[next++]) {
    const current = scenario;

    try {
      const [a, b] = await Promise.all([runScenario(current, config(expected)), runScenario(current, config(got))]);
      const found: DiffRecord[] = [];

      for (const name of new Set([...a, ...b].map((transcript) => transcript.client))) {
        const ta = a.find((transcript) => transcript.client === name);
        const tb = b.find((transcript) => transcript.client === name);

        const record = compareClient({
          scenario: current.name,
          steps: current.steps,
          client: name,
          expected: ta === undefined ? [] : normaliseTranscript(ta, rules),
          got: tb === undefined ? [] : normaliseTranscript(tb, rules),
        });

        clients += 1;

        if (record !== null) {
          found.push(record);
        }
      }

      records.push(...found);

      if (found.length > 0) {
        writeFileSync(join(out, "transcripts", `${current.name}.json`), `${JSON.stringify({ scenario: current, expected: a, got: b }, null, 1)}\n`);
      }
    } catch (error) {
      failures.push(`${current.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
};

await Promise.all(Array.from({ length: Math.max(1, Number(values.jobs)) }, worker));

const groups = groupRecords(records);

const summary = {
  label: values.label,
  expected: values.a,
  got: values.b,
  scenarios: scenarios.length,
  clients,
  seconds: Math.round((Date.now() - started) / 1000),
  settings: `settle ${values.settle}ms, timeout ${values.timeout}ms, random ${values.random} from seed ${seed}, length ${values.length}, jobs ${values.jobs}`,
  allowlistRules: rules.length,
  failures,
};

writeFileSync(join(out, "records.json"), `${JSON.stringify({ summary, records }, null, 1)}\n`);

writeFileSync(join(out, "report.md"), renderReport(summary, groups));

console.log(`${values.label}: ${scenarios.length} scenarios, ${clients} clients, ${records.length} differing in ${groups.length} groups, ${failures.length} failed to run -> ${join(out, "report.md")}`);
