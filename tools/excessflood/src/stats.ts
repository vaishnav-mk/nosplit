import { histogram, record, toWire, type Histogram, type HistogramWire } from "./histogram.ts";

export type Phase = "connecting" | "sending" | "draining" | "done" | "stopped";

// The sentBy key for DMs, which have one recipient each.
export const DM = "@dm";

export const PHASE_ORDER: readonly Phase[] = ["connecting", "sending", "draining", "done", "stopped"];

export type Timing = "connect" | "register" | "join" | "echo";

export interface Count {
  readonly key: string;
  readonly n: number;
}

export type Counts = readonly Count[];

export interface Timed<K> {
  readonly key: K;
  readonly h: HistogramWire;
}

export interface SwarmStats {
  readonly swarm: number;
  // 1 for a swarm; a squad's per-region merge counts the swarms it folded in.
  readonly swarms: number;
  readonly region: string;
  // Comma-separated once merged.
  readonly colo: string;
  readonly phase: Phase;
  readonly bots: number;
  readonly open: number;
  readonly registered: number;
  readonly joined: number;
  readonly sent: number;
  readonly received: number;
  // JOIN, PART and QUIT lines about other users: the O(members^2) cost of a big channel's churn.
  readonly presence: number;
  readonly timings: readonly Timed<Timing>[];
  readonly latency: readonly Timed<string>[];
  readonly sentBy: Counts;
  readonly members: Counts;
  readonly errors: Counts;
  readonly disconnects: Counts;
}

const MAX_REASONS = 40;

function bump(map: Map<string, number>, key: string, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

export class Recorder {
  open = 0;
  registered = 0;
  joined = 0;
  sent = 0;
  received = 0;
  presence = 0;
  readonly timings = new Map<Timing, Histogram>();
  readonly latency = new Map<string, Histogram>();
  readonly sentBy = new Map<string, number>();
  readonly members = new Map<string, number>();
  readonly errors = new Map<string, number>();
  readonly disconnects = new Map<string, number>();

  time(kind: Timing, ms: number): void {
    const h = this.timings.get(kind) ?? histogram();
    this.timings.set(kind, h);
    record(h, ms);
  }

  delivered(pair: string, ms: number): void {
    const h = this.latency.get(pair) ?? histogram();
    this.latency.set(pair, h);
    record(h, ms);
    this.received++;
  }

  member(channel: string, delta: number): void {
    bump(this.members, channel, delta);
  }

  message(channel: string): void {
    this.sent++;
    bump(this.sentBy, channel);
  }

  error(reason: string): void {
    this.tally(this.errors, reason);
  }

  disconnect(reason: string): void {
    this.tally(this.disconnects, reason);
  }

  snapshot(head: Pick<SwarmStats, "swarm" | "swarms" | "region" | "colo" | "phase" | "bots">): SwarmStats {
    return {
      ...head,
      open: this.open,
      registered: this.registered,
      joined: this.joined,
      sent: this.sent,
      received: this.received,
      presence: this.presence,
      timings: [...this.timings].map(([key, h]) => ({ key, h: toWire(h) })),
      latency: [...this.latency].map(([key, h]) => ({ key, h: toWire(h) })),
      sentBy: [...this.sentBy].map(([key, n]) => ({ key, n })),
      members: [...this.members].map(([key, n]) => ({ key, n })),
      errors: [...this.errors].map(([key, n]) => ({ key, n })),
      disconnects: [...this.disconnects].map(([key, n]) => ({ key, n })),
    };
  }

  private tally(map: Map<string, number>, reason: string): void {
    const key = reason.slice(0, 120);
    bump(map, map.has(key) || map.size < MAX_REASONS ? key : "other");
  }
}
