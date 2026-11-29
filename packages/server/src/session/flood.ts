// Ergo's fakelag lets 5 lines through at once, then 2 per second, and delays the rest instead of dropping anyone.
// We disconnect instead of delaying, so the bucket is far looser, like hybrid's 20 lines/s plus a backlog:
// client pacing (irssi, weechat: ~2 lines/s after 5), a connect burst or a 32-line multiline batch never trip it.
export const FLOOD_BURST = 100;
export const FLOOD_LINES_PER_SECOND = 10;
export const FLOOD_REASON = "Excess Flood";

// One token per line, refilled continuously up to the burst.
export class FloodBucket {
  #tokens = FLOOD_BURST;
  #at: number;

  constructor(now: number) {
    this.#at = now;
  }

  // False once the client sent more than the bucket holds: the session drops it.
  take(now: number): boolean {
    this.#tokens = Math.min(FLOOD_BURST, this.#tokens + ((now - this.#at) / 1000) * FLOOD_LINES_PER_SECOND);
    this.#at = now;
    this.#tokens -= 1;

    return this.#tokens >= 0;
  }
}
