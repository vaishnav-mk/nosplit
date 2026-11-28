import type { DiffRecord } from "./compare.ts";

export interface RunSummary {
  readonly label: string;
  readonly expected: string;
  readonly got: string;
  readonly scenarios: number;
  readonly clients: number;
  readonly seconds: number;
  readonly settings: string;
  readonly allowlistRules: number;
  readonly failures: readonly string[];
}

export interface Group {
  readonly fingerprint: string;
  readonly records: readonly DiffRecord[];
}

export function groupRecords(records: readonly DiffRecord[]): Group[] {
  return [...Map.groupBy(records, (record) => record.fingerprint)]
    .map(([fingerprint, grouped]) => ({ fingerprint, records: grouped }))
    .sort((a, b) => b.records.length - a.records.length || a.fingerprint.localeCompare(b.fingerprint));
}

const code = (text: string | null): string => (text === null ? "(none)" : `\`${text.replaceAll("`", "'").replaceAll("|", "\\|")}\``);

export function renderReport(summary: RunSummary, groups: readonly Group[]): string {
  const total = groups.reduce((sum, group) => sum + group.records.length, 0);

  const lines = [
    `# differ: ${summary.label}`,
    "",
    `Expected (oracle) \`${summary.expected}\`, got \`${summary.got}\`. ${summary.scenarios} scenarios, ${summary.clients} clients compared in ${summary.seconds}s (${summary.settings}). Allowlist: ${summary.allowlistRules} rules.`,
    "",
    `**${total} differing clients in ${groups.length} fingerprint groups.**`,
    "",
  ];

  if (summary.failures.length > 0) {
    lines.push("## Scenarios that failed to run", "", ...summary.failures.map((failure) => `- ${failure}`), "");
  }

  if (groups.length > 0) {
    lines.push("## Groups", "", "| # | count | fingerprint | scenarios |", "| --- | --- | --- | --- |");
    lines.push(...groups.map((group, i) => `| ${i + 1} | ${group.records.length} | ${group.fingerprint} | ${[...new Set(group.records.map((record) => record.scenario))].slice(0, 4).join(", ")} |`), "");
  }

  for (const [i, group] of groups.entries()) {
    lines.push(`## ${i + 1}. ${group.fingerprint}`, "");

    for (const record of group.records.slice(0, 3)) {
      lines.push(
        `- \`${record.scenario}\` client \`${record.client}\`, step ${record.step} (${code(record.stepLine)}), line ${record.index}, length ${record.lengthDiff >= 0 ? "+" : ""}${record.lengthDiff}`,
        `  - expected ${code(record.expected)}`,
        `  - got ${code(record.got)}`,
        `  - context expected: ${record.context.expected.map(code).join(" / ")}`,
        `  - context got: ${record.context.got.map(code).join(" / ")}`,
      );
    }

    if (group.records.length > 3) {
      lines.push(`- ... and ${group.records.length - 3} more in records.json`);
    }

    lines.push("");
  }

  return lines.join("\n");
}
