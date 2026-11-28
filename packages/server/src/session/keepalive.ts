export const TICK_MS = 10_000;
export const PING_AFTER_MS = 90_000;
export const TIMEOUT_MS = 240_000;
export const TIMEOUT_REASON = "Ping timeout: 240 seconds";

export type Keepalive = "ping" | "timeout" | "idle";

export function keepalive(idleMs: number, pinged: boolean): Keepalive {
  if (idleMs >= TIMEOUT_MS) return "timeout";

  if (idleMs >= PING_AFTER_MS && !pinged) return "ping";

  return "idle";
}
