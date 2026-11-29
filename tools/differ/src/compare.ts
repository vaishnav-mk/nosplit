import type { Message } from "@nosplit/protocol";

import type { Line } from "./normalise.ts";
import { StepKind, type Step } from "./types.ts";

export const ParamField = { Source: "source", Tags: "tags", Count: "count" } as const;

export type ParamField = (typeof ParamField)[keyof typeof ParamField];

export type ParamDiff = number | ParamField | null;

export interface DiffRecord {
  readonly scenario: string;
  readonly client: string;
  readonly step: number;
  readonly stepLine: string;
  readonly index: number;
  readonly expected: string | null;
  readonly got: string | null;
  readonly expectedCommand: string;
  readonly gotCommand: string;
  readonly param: ParamDiff;
  readonly lengthDiff: number;
  readonly fingerprint: string;
  readonly context: { readonly expected: readonly string[]; readonly got: readonly string[] };
}

export interface ClientPair {
  readonly scenario: string;
  readonly steps: readonly Step[];
  readonly client: string;
  readonly expected: readonly Line[];
  readonly got: readonly Line[];
}

export function describeStep(step: Step | undefined): string {
  if (step === undefined) {
    return "<end>";
  }

  return step.kind === StepKind.Connect ? `${step.client}: CONNECT ${step.nick}${step.caps.length > 0 ? ` caps=${step.caps.join(",")}` : ""}` : `${step.client}: ${step.line}`;
}

function paramDiff(a: Message | null, b: Message | null): ParamDiff {
  if (a === null || b === null || a.command !== b.command) {
    return null;
  }

  const index = a.params.findIndex((param, i) => param !== b.params[i]);

  if (index !== -1) {
    return index;
  }

  if (a.params.length !== b.params.length) {
    return a.params.length;
  }

  return a.source === b.source ? ParamField.Tags : ParamField.Source;
}

const commandOf = (line: Line | undefined): string => (line === undefined ? "<end>" : (line.message?.command ?? line.text));

// The first differing line for one client, as a fingerprintable record; null when identical.
export function compareClient(pair: ClientPair): DiffRecord | null {
  const { expected, got } = pair;
  const index = Array.from({ length: Math.max(expected.length, got.length) }, (_, i) => i).find((i) => expected[i]?.text !== got[i]?.text);

  if (index === undefined) {
    return null;
  }

  const a = expected[index];
  const b = got[index];
  // The earlier of the two steps: a reply that is missing on one side was caused by that step.
  const step = Math.min(a?.step ?? Infinity, b?.step ?? Infinity);
  const stepLine = describeStep(pair.steps[step]);
  const stepCommand = stepLine.split(" ")[1] ?? "";
  const param = paramDiff(a?.message ?? null, b?.message ?? null);
  const lengthDiff = got.length - expected.length;
  const expectedCommand = commandOf(a);
  const gotCommand = commandOf(b);
  const where = param === null ? "" : ` param ${param}`;

  return {
    scenario: pair.scenario,
    client: pair.client,
    step,
    stepLine,
    index,
    expected: a?.text ?? null,
    got: b?.text ?? null,
    expectedCommand,
    gotCommand,
    param,
    lengthDiff,
    // Length difference stays out of the key: it varies with scenario length, not with the bug.
    fingerprint: `after ${stepCommand}: expected ${expectedCommand}, got ${gotCommand}${where}`,
    context: {
      expected: expected.slice(Math.max(0, index - 2), index + 3).map((line) => line.text),
      got: got.slice(Math.max(0, index - 2), index + 3).map((line) => line.text),
    },
  };
}
