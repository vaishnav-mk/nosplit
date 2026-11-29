import { histogram, mergeWire, quantiles, type Histogram, type Quantiles } from "./histogram.ts";
import { DM, MAX_DROPS, Phase, PHASE_ORDER, type Counts, type Drop, type SwarmStats, type Timing } from "./stats.ts";

export interface RegionRow {
  readonly region: string;
  readonly colos: string;
  readonly swarms: number;
  readonly bots: number;
  readonly open: number;
  readonly registered: number;
  readonly joined: number;
  readonly sent: number;
  readonly received: number;
}

export interface PairRow extends Quantiles {
  readonly pair: string;
}

export interface TimingRow extends Quantiles {
  readonly kind: Timing;
}

export interface RegionTimingRow extends TimingRow {
  readonly region: string;
}

export interface Summary {
  readonly runId: string;
  readonly label: string;
  readonly phase: Phase;
  readonly elapsedS: number;
  readonly swarms: number;
  readonly swarmsUp: number;
  readonly bots: number;
  readonly open: number;
  readonly registered: number;
  readonly joined: number;
  readonly sent: number;
  readonly received: number;
  readonly presence: number;
  readonly reconnected: number;
  readonly expected: number;
  readonly loss: number;
  // Errors plus disconnects, minus drops that reconnected, per bot.
  readonly errorRate: number;
  readonly timings: readonly TimingRow[];
  // Register and join per bot region: where the server's round trips cost most.
  readonly regionTimings: readonly RegionTimingRow[];
  readonly latency: Quantiles;
  readonly pairs: readonly PairRow[];
  readonly regions: readonly RegionRow[];
  readonly errors: Counts;
  readonly disconnects: Counts;
  readonly drops: readonly Drop[];
}

export interface RunHead {
  readonly runId: string;
  readonly label: string;
  readonly swarms: number;
  readonly startAt: number;
  readonly now: number;
}

function addCounts(into: Map<string, number>, counts: Counts): void {
  for (const { key, n } of counts) into.set(key, (into.get(key) ?? 0) + n);
}

function histogramOf<K>(map: Map<K, Histogram>, key: K): Histogram {
  const h = map.get(key) ?? histogram();
  map.set(key, h);

  return h;
}

export function summarize(head: RunHead, stats: readonly SwarmStats[], failures: Counts): Summary {
  const timings = new Map<Timing, Histogram>();
  const regionTimings = new Map<string, Map<Timing, Histogram>>();
  const pairs = new Map<string, Histogram>();
  const all = histogram();
  const sentBy = new Map<string, number>();
  const members = new Map<string, number>();
  const errors = new Map<string, number>();
  addCounts(errors, failures);
  const disconnects = new Map<string, number>();
  const regions = new Map<string, { row: RegionRow; colos: Set<string> }>();
  let phase: Phase = stats.length === 0 ? Phase.Connecting : Phase.Stopped;

  for (const s of stats) {
    for (const { key, h } of s.timings) {
      mergeWire(histogramOf(timings, key), h);
      const byKind = regionTimings.get(s.region) ?? new Map<Timing, Histogram>();

      regionTimings.set(s.region, byKind);
      mergeWire(histogramOf(byKind, key), h);
    }

    for (const { key, h } of s.latency) {
      mergeWire(histogramOf(pairs, key), h);
      mergeWire(all, h);
    }

    addCounts(sentBy, s.sentBy);
    addCounts(members, s.members);
    addCounts(errors, s.errors);
    addCounts(disconnects, s.disconnects);

    if (PHASE_ORDER.indexOf(s.phase) < PHASE_ORDER.indexOf(phase)) phase = s.phase;

    const entry = regions.get(s.region) ?? { row: { region: s.region, colos: "", swarms: 0, bots: 0, open: 0, registered: 0, joined: 0, sent: 0, received: 0 }, colos: new Set<string>() };
    const r = entry.row;

    for (const colo of s.colo.split(",")) entry.colos.add(colo);
    regions.set(s.region, {
      colos: entry.colos,
      row: { ...r, swarms: r.swarms + s.swarms, bots: r.bots + s.bots, open: r.open + s.open, registered: r.registered + s.registered, joined: r.joined + s.joined, sent: r.sent + s.sent, received: r.received + s.received },
    });
  }

  const rows = [...regions.values()].map(({ row, colos }) => ({ ...row, colos: [...colos].sort().join(",") }));
  const total = (key: "bots" | "open" | "registered" | "joined" | "sent" | "received") => rows.reduce((n, r) => n + r[key], 0);
  let expected = 0;

  for (const [channel, sent] of sentBy) expected += channel === DM ? sent : sent * Math.max(0, (members.get(channel) ?? 0) - 1);
  const received = total("received");
  const bots = total("bots");
  const reconnected = stats.reduce((n, s) => n + s.reconnected, 0);
  const faults = [...errors.values(), ...disconnects.values()].reduce((a, b) => a + b, -reconnected);

  return {
    runId: head.runId,
    label: head.label,
    phase,
    elapsedS: Math.round((head.now - head.startAt) / 1000),
    swarms: head.swarms,
    swarmsUp: stats.reduce((n, s) => n + s.swarms, 0),
    bots,
    open: total("open"),
    registered: total("registered"),
    joined: total("joined"),
    sent: total("sent"),
    received,
    presence: stats.reduce((n, s) => n + s.presence, 0),
    reconnected,
    expected,
    loss: expected === 0 ? 0 : Math.max(0, 1 - received / expected),
    errorRate: bots === 0 ? 0 : faults / bots,
    timings: [...timings].map(([kind, h]) => ({ kind, ...quantiles(h) })),
    regionTimings: [...regionTimings]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .flatMap(([region, byKind]) => [...byKind].map(([kind, h]) => ({ region, kind, ...quantiles(h) }))),
    latency: quantiles(all),
    pairs: [...pairs].sort((a, b) => a[0].localeCompare(b[0])).map(([pair, h]) => ({ pair, ...quantiles(h) })),
    regions: rows.sort((a, b) => a.region.localeCompare(b.region)),
    errors: [...errors].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n),
    disconnects: [...disconnects].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n),
    drops: stats.flatMap((s) => s.drops).slice(0, MAX_DROPS * 4),
  };
}

