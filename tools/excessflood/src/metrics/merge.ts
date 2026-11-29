import { histogram, mergeWire, toWire, type Histogram } from "./histogram.ts";
import { MAX_DROPS, PHASE_ORDER, type Count, type Drop, type SwarmStats, type Timed, type Timing } from "./stats.ts";

interface Merged {
  head: SwarmStats;
  readonly colos: Set<string>;
  readonly timings: Map<Timing, Histogram>;
  readonly latency: Map<string, Histogram>;
  readonly counts: Map<CountField, Map<string, number>>;
  readonly drops: Drop[];
}

type CountField = "sentBy" | "members" | "errors" | "disconnects";

const COUNT_FIELDS: readonly CountField[] = ["sentBy", "members", "errors", "disconnects"];

function addTimed<K extends string>(into: Map<K, Histogram>, list: readonly Timed<K>[]): void {
  for (const { key, h } of list) {
    const merged = into.get(key) ?? histogram();

    into.set(key, merged);
    mergeWire(merged, h);
  }
}

function wire<K extends string>(map: Map<K, Histogram>): Timed<K>[] {
  return [...map].map(([key, h]) => ({ key, h: toWire(h) }));
}

function counts(map: Map<string, number> | undefined): Count[] {
  return [...(map ?? [])].map(([key, n]) => ({ key, n }));
}

// One SwarmStats per region out of many swarms', so a squad's reply stays the same size however many swarms it holds.
export function mergeByRegion(stats: readonly SwarmStats[]): SwarmStats[] {
  const regions = new Map<string, Merged>();

  for (const s of stats) {
    const entry = regions.get(s.region);

    if (entry === undefined) {
      const fresh: Merged = { head: s, colos: new Set(), timings: new Map(), latency: new Map(), counts: new Map(COUNT_FIELDS.map((f) => [f, new Map()])), drops: [] };

      regions.set(s.region, fresh);
      merge(fresh, s, true);
    } else merge(entry, s, false);
  }

  return [...regions.values()].map(({ head, colos, timings, latency, counts: byField, drops }) => ({
    ...head,
    colo: [...colos].sort().join(","),
    timings: wire(timings),
    latency: wire(latency),
    sentBy: counts(byField.get("sentBy")),
    members: counts(byField.get("members")),
    errors: counts(byField.get("errors")),
    disconnects: counts(byField.get("disconnects")),
    drops,
  }));
}

function merge(into: Merged, s: SwarmStats, first: boolean): void {
  for (const colo of s.colo.split(",")) into.colos.add(colo);
  addTimed(into.timings, s.timings);
  addTimed(into.latency, s.latency);
  into.drops.push(...s.drops.slice(0, MAX_DROPS - into.drops.length));

  for (const field of COUNT_FIELDS) {
    const map = into.counts.get(field) ?? new Map<string, number>();

    into.counts.set(field, map);

    for (const { key, n } of s[field]) map.set(key, (map.get(key) ?? 0) + n);
  }

  if (first) return;
  const h = into.head;
  const phase = PHASE_ORDER.indexOf(s.phase) < PHASE_ORDER.indexOf(h.phase) ? s.phase : h.phase;

  into.head = {
    ...h,
    phase,
    swarms: h.swarms + s.swarms,
    bots: h.bots + s.bots,
    open: h.open + s.open,
    registered: h.registered + s.registered,
    joined: h.joined + s.joined,
    sent: h.sent + s.sent,
    received: h.received + s.received,
    presence: h.presence + s.presence,
    reconnected: h.reconnected + s.reconnected,
  };
}
