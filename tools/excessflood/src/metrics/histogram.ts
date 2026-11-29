// Log buckets, 5% wide: mergeable across swarms, quantile error under 5%.
const GROWTH = 1.05;
const LOG_GROWTH = Math.log(GROWTH);

export interface Histogram {
  readonly buckets: Map<number, number>;
  n: number;
  max: number;
}

export interface Quantiles {
  readonly n: number;
  readonly p50: number;
  readonly p90: number;
  readonly p99: number;
  readonly max: number;
}

export interface HistogramWire {
  readonly n: number;
  readonly max: number;
  readonly keys: readonly number[];
  readonly counts: readonly number[];
}

export function histogram(): Histogram {
  return { buckets: new Map(), n: 0, max: 0 };
}

export function record(h: Histogram, ms: number): void {
  const value = Math.max(0, ms);
  const bucket = value < 1 ? 0 : Math.floor(Math.log(value) / LOG_GROWTH) + 1;
  h.buckets.set(bucket, (h.buckets.get(bucket) ?? 0) + 1);
  h.n++;
  h.max = Math.max(h.max, value);
}

export function toWire(h: Histogram): HistogramWire {
  return { n: h.n, max: h.max, keys: [...h.buckets.keys()], counts: [...h.buckets.values()] };
}

export function mergeWire(into: Histogram, wire: HistogramWire): void {
  wire.keys.forEach((bucket, i) => into.buckets.set(bucket, (into.buckets.get(bucket) ?? 0) + (wire.counts[i] ?? 0)));
  into.n += wire.n;
  into.max = Math.max(into.max, wire.max);
}

export function quantiles(h: Histogram): Quantiles {
  const sorted = [...h.buckets].sort((a, b) => a[0] - b[0]);

  const at = (q: number): number => {
    const rank = Math.ceil(q * h.n);
    let seen = 0;

    for (const [bucket, c] of sorted) {
      seen += c;

      if (seen >= rank) return bucket === 0 ? 0 : Math.min(h.max, Math.round(GROWTH ** bucket));
    }

    return h.max;
  };

  return { n: h.n, p50: at(0.5), p90: at(0.9), p99: at(0.99), max: Math.round(h.max) };
}
