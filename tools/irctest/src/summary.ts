import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { parseJunit } from "./junit.ts";
import { buildReport, renderMarkdown } from "./report.ts";

// usage: node summary.ts --dir results/<label> --label L --target host:port --commit SHA --started ISO --seconds N --args "..."
// Reads <dir>/junit.xml and <dir>/important.txt, writes <dir>/summary.json and <dir>/summary.md.
const { values } = parseArgs({
  options: {
    dir: { type: "string", default: "." },
    label: { type: "string", default: "" },
    target: { type: "string", default: "" },
    commit: { type: "string", default: "" },
    started: { type: "string", default: "" },
    seconds: { type: "string", default: "0" },
    args: { type: "string", default: "" },
  },
});

const results = parseJunit(readFileSync(join(values.dir, "junit.xml"), "utf8"));
const important = new Set(readFileSync(join(values.dir, "important.txt"), "utf8").split("\n").filter((line) => line !== ""));

const report = buildReport({
  label: values.label,
  target: values.target,
  irctestCommit: values.commit,
  startedAt: values.started,
  durationSeconds: Number(values.seconds),
  pytestArgs: values.args,
  results,
  important,
});

writeFileSync(join(values.dir, "summary.json"), `${JSON.stringify(report, null, 2)}\n`);

writeFileSync(join(values.dir, "summary.md"), renderMarkdown(report));

const i = report.important;

console.log(`${values.label}: all ${report.totals.passed}/${report.totals.total} passed; important ${i.passRate}% (${i.passed}/${i.total + i.missing}), ${i.failed + i.error} failed, ${i.skipped} skipped, ${i.missing} not run`);
