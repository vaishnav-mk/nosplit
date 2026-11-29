export const StepKind = { Connect: "connect", Send: "send" } as const;

export type StepKind = (typeof StepKind)[keyof typeof StepKind];

export interface ConnectStep {
  readonly kind: typeof StepKind.Connect;
  readonly client: string;
  readonly nick: string;
  readonly caps: readonly string[];
}

export interface SendStep {
  readonly kind: typeof StepKind.Send;
  readonly client: string;
  readonly line: string;
}

export type Step = ConnectStep | SendStep;

export interface Scenario {
  readonly name: string;
  readonly steps: readonly Step[];
}

// Scenario files are functions of a namer, so every run gets its own nicks and channels
// (servers keep state between runs) while both targets see identical names.
export type Namer = (base: string) => string;

export type ScenarioFactory = (name: Namer) => Scenario;

export interface Recorded {
  readonly step: number;
  readonly line: string;
}

export interface Transcript {
  readonly client: string;
  readonly serverName: string;
  readonly lines: readonly Recorded[];
}

export interface Target {
  readonly host: string;
  readonly port: number;
}

export interface RunConfig {
  readonly target: Target;
  readonly settleMs: number;
  readonly timeoutMs: number;
}

export const CLOSED = "<closed>";
