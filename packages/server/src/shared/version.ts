import { closeQuietly } from "./close.ts";
import { log } from "./log.ts";

// After a deploy, objects holding WebSockets keep running the old code for minutes, so new request kinds and ops
// fail on them. Callers say which version they run; an object behind them restarts onto the new code.
export const VERSION_HEADER = "X-Nosplit-Version";

// A restart that came back on the same old code (rollout still spreading) waits this long before trying again.
export const RESTART_COOLDOWN_MS = 10 * 60_000;
const RESTARTED_AT = "version_restart";

// A relay or channel on old code throws on a request or op kind it doesn't know and never replies; nothing waits longer.
export const REQUEST_TIMEOUT_MS = 10_000;

// WebSocket close code 1012: service restart. Clients reconnect.
const SERVICE_RESTART = 1012;

export function versionTag(version: WorkerVersionMetadata): string {
  return `${version.timestamp} ${version.id}`;
}

// Only a strictly newer upload than our own counts, and never twice within the cooldown.
export function shouldRestart(own: WorkerVersionMetadata, peer: string | null, restartedAt: number | null, now: number): boolean {
  const [timestamp = "", id = ""] = (peer ?? "").split(" ");
  const theirs = Date.parse(timestamp);

  if (Number.isNaN(theirs) || id === own.id || theirs <= Date.parse(own.timestamp)) return false;

  return restartedAt === null || now - restartedAt >= RESTART_COOLDOWN_MS;
}

// Closes the object's accepted sockets and aborts it when `peer` runs newer code. The abort throws.
export function restartIfOutdated(ctx: DurableObjectState, own: WorkerVersionMetadata, peer: string | null, object: string): void {
  const restartedAt = ctx.storage.kv.get<number>(RESTARTED_AT) ?? null;

  if (!shouldRestart(own, peer, restartedAt, Date.now())) return;

  ctx.storage.kv.put(RESTARTED_AT, Date.now());
  log("version_restart", { object, own: versionTag(own), peer });

  for (const ws of ctx.getWebSockets()) closeQuietly(ws, SERVICE_RESTART, "restarting on a new version");

  ctx.abort(`newer version ${peer ?? ""}`);
}

const REDIAL_DELAYS_MS = [250, 1000];

// Dials an object that may be mid-restart (version restart, deploy): two more tries before giving up.
export async function redial<T>(dial: () => Promise<T>): Promise<T> {
  for (const delay of REDIAL_DELAYS_MS) {
    try {
      return await dial();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  return dial();
}
