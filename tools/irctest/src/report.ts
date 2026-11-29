import { Status, type TestResult } from "./junit.ts";

export type Counts = Record<Status, number> & { total: number };

export interface FileCounts {
  readonly file: string;
  readonly counts: Counts;
}

export interface ReportTest extends TestResult {
  readonly important: boolean;
}

export interface Report {
  readonly label: string;
  readonly target: string;
  readonly irctestCommit: string;
  readonly startedAt: string;
  readonly durationSeconds: number;
  readonly pytestArgs: string;
  readonly totals: Counts;
  readonly important: Counts & { missing: number; passRate: number; passRateOfRun: number };
  readonly files: readonly FileCounts[];
  readonly tests: readonly ReportTest[];
}

export interface ReportInput {
  readonly label: string;
  readonly target: string;
  readonly irctestCommit: string;
  readonly startedAt: string;
  readonly durationSeconds: number;
  readonly pytestArgs: string;
  readonly results: readonly TestResult[];
  readonly important: ReadonlySet<string>;
}

function count(results: Iterable<TestResult>): Counts {
  const counts: Counts = { passed: 0, failed: 0, error: 0, skipped: 0, total: 0 };

  for (const result of results) {
    counts[result.status] += 1;
    counts.total += 1;
  }

  return counts;
}

const round = (value: number): number => Math.round(value * 1000) / 10;

export function buildReport(input: ReportInput): Report {
  const tests = input.results.map((result) => ({ ...result, important: input.important.has(result.id) }));
  const byFile = Map.groupBy(tests, (test) => test.file);
  const importantCounts = count(tests.values().filter((test) => test.important));
  const seen = new Set(tests.map((test) => test.id));
  const missing = [...input.important].filter((id) => !seen.has(id)).length;
  const ran = importantCounts.passed + importantCounts.failed + importantCounts.error;
  // Skips count against passRate: on nosplit a skip usually means a NAKed cap, i.e. not implemented.
  const denominator = importantCounts.total + missing;

  return {
    label: input.label,
    target: input.target,
    irctestCommit: input.irctestCommit,
    startedAt: input.startedAt,
    durationSeconds: input.durationSeconds,
    pytestArgs: input.pytestArgs,
    totals: count(tests),
    important: {
      ...importantCounts,
      missing,
      passRate: denominator === 0 ? 0 : round(importantCounts.passed / denominator),
      passRateOfRun: ran === 0 ? 0 : round(importantCounts.passed / ran),
    },
    files: [...byFile].sort(([a], [b]) => a.localeCompare(b)).map(([file, fileTests]) => ({ file, counts: count(fileTests) })),
    tests,
  };
}

const row = (cells: readonly (string | number)[]): string => `| ${cells.join(" | ")} |`;

export function renderMarkdown(report: Report): string {
  const t = report.totals;
  const i = report.important;
  const notPassed = report.tests.filter((test) => test.status !== Status.Passed);

  const lines = [
    `# irctest: ${report.label}`,
    "",
    `Target \`${report.target}\`, irctest \`${report.irctestCommit.slice(0, 12)}\`, started ${report.startedAt}, ${report.durationSeconds}s, pytest args \`${report.pytestArgs}\`.`,
    "",
    `**Important pass rate: ${i.passRate}%** (${i.passed} of ${i.total + i.missing}; skips and missing count as not passed). Of the important tests that ran: ${i.passRateOfRun}%.`,
    "",
    row(["", "passed", "failed", "error", "skipped", "total"]),
    row(["---", "---", "---", "---", "---", "---"]),
    row(["all", t.passed, t.failed, t.error, t.skipped, t.total]),
    row(["important", i.passed, i.failed, i.error, i.skipped, `${i.total} (+${i.missing} not run)`]),
    "",
    "## Per file",
    "",
    row(["file", "passed", "failed", "error", "skipped"]),
    row(["---", "---", "---", "---", "---"]),
    ...report.files.map((f) => row([f.file.replace("irctest/server_tests/", ""), f.counts.passed, f.counts.failed, f.counts.error, f.counts.skipped])),
    "",
    "## Not passed",
    "",
    "`*` marks important tests.",
    "",
    row(["test", "status", "message"]),
    row(["---", "---", "---"]),
    ...notPassed.map((test) => row([`${test.important ? "* " : ""}\`${test.id.replace("irctest/server_tests/", "")}\``, test.status, test.message.replaceAll("|", "\\|").slice(0, 160)])),
    "",
    `Per-test results for all ${report.tests.length} tests (including passes) are in summary.json.`,
    "",
  ];

  return lines.join("\n");
}
