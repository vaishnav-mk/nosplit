import * as v from "valibot";

import { WIRE_VERSION } from "../../wire/frames.ts";
import { log } from "../log.ts";
import { CloseCode, closeQuietly } from "./close.ts";

// X-Nosplit-Wire from a peer: a plain integer, anything else counts as 0.
const WireVersionSchema = v.pipe(v.string(), v.digits(), v.transform(Number));

// A restart that came back on the same old code (rollout still spreading) waits this long before trying again.
export const RESTART_COOLDOWN_MS = 10 * 60_000;
const RESTARTED_AT = "version_restart";

// A relay or channel on old code throws on a request or op kind it doesn't know; nothing waits longer than this.
export const REQUEST_TIMEOUT_MS = 10_000;

// Only a strictly higher wire version than our own counts, and never twice within the cooldown. Code deploys keep
// objects running (deferred code updates); only a wire change they can't speak restarts them.
export function shouldRestart(own: number, peer: string | null, restartedAt: number | null, now: number): boolean {
  const parsed = v.safeParse(WireVersionSchema, peer);
  const theirs = parsed.success ? parsed.output : 0;

  if (theirs <= own) return false;

  return restartedAt === null || now - restartedAt >= RESTART_COOLDOWN_MS;
}

// Closes the object's accepted sockets and aborts it when `peer` speaks a newer wire version. The abort throws.
export function restartIfOutdated(ctx: DurableObjectState, peer: string | null, object: string): void {
  const stored = ctx.storage.kv.get(RESTARTED_AT);
  const restartedAt = v.is(v.number(), stored) ? stored : null;

  if (!shouldRestart(WIRE_VERSION, peer, restartedAt, Date.now())) return;

  ctx.storage.kv.put(RESTARTED_AT, Date.now());
  log("version_restart", { object, own: WIRE_VERSION, peer });

  for (const ws of ctx.getWebSockets()) closeQuietly(ws, CloseCode.ServiceRestart, "restarting on a new wire version");

  ctx.abort(`newer wire version ${peer ?? ""}`);
}

const REDIAL_DELAYS_MS = [250, 1000];

// Dials an object that may be mid-restart (wire version restart, code update): two more tries before giving up.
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
