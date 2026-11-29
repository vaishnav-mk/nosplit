import { defined } from "@nosplit/protocol";

// Frames for relay links, sent at most once per TICK_MS per link. A busy channel sends one batch per relay per tick
// instead of one frame per relay per message: links x messages sends capped at links x 100/s. Idle, a frame goes out
// right after the op that made it. Flushes ride on the ops themselves: under load a DO's timers fire late, so a timer
// only covers the tail when no op follows.
export const TICK_MS = 10;

export interface OutboxHost {
  // Linked relays; each takes the frames addressed to it, in order, as one batch.
  relays(): Iterable<string>;
  send(relay: string, frames: readonly string[]): void;
  defer(flush: () => void, ms: number): void;
}

interface Entry {
  readonly json: string;
  // null: every relay.
  readonly to: ReadonlySet<string> | null;
}

export class Outbox {
  readonly #host: OutboxHost;
  #entries: Entry[] = [];
  #flushedAt = 0;
  #scheduled = false;

  constructor(host: OutboxHost) {
    this.#host = host;
  }

  push(to: ReadonlySet<string> | null, json: string): void {
    this.#entries.push({ json, to });
  }

  // After each op: flush when a tick has passed since the last one, else leave a timer for the tail.
  settle(now: number): void {
    if (now - this.#flushedAt >= TICK_MS) return this.flush(now);

    if (this.#scheduled || this.#entries.length === 0) return;

    this.#scheduled = true;
    this.#host.defer(() => {
      this.#scheduled = false;
      this.flush(Date.now());
    }, this.#flushedAt + TICK_MS - now);
  }

  flush(now: number): void {
    const entries = this.#entries;

    if (entries.length === 0) return;

    this.#entries = [];
    this.#flushedAt = now;

    // Most relays get the same frames (broadcasts); build each distinct list once.
    const lists = new Map<string, string[]>();

    for (const relay of this.#host.relays()) {
      const picked = entries.flatMap((entry, index) => (entry.to === null || entry.to.has(relay) ? [index] : []));
      const key = picked.join(",");
      const frames = lists.get(key) ?? picked.map((index) => defined(entries[index], "a picked outbox entry").json);

      lists.set(key, frames);

      if (frames.length > 0) this.#host.send(relay, frames);
    }
  }
}
