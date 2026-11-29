export const TICK_MS = 10_000;
export const PING_AFTER_MS = 90_000;
export const TIMEOUT_MS = 240_000;
export const TIMEOUT_REASON = "Ping timeout: 240 seconds";

export const Keepalive = { Ping: "ping", Timeout: "timeout", Idle: "idle" } as const;

export type Keepalive = (typeof Keepalive)[keyof typeof Keepalive];

export function keepalive(idleMs: number, pinged: boolean): Keepalive {
  if (idleMs >= TIMEOUT_MS) return Keepalive.Timeout;

  if (idleMs >= PING_AFTER_MS && !pinged) return Keepalive.Ping;

  return Keepalive.Idle;
}
