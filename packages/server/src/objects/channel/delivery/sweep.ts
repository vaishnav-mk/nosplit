import type { StoredMember } from "../store/store.ts";

export const GRACE_MS = 120_000;

export interface SweepPlan {
  readonly detach: readonly string[];
  readonly reattach: readonly string[];
  readonly expire: readonly string[];
  // When to sweep again, if anyone is still detached.
  readonly next: number | null;
}

// Members whose relay has no link are detached; past the grace period they quit.
export function planSweep(members: readonly StoredMember[], linked: ReadonlySet<string>, now: number): SweepPlan {
  const detach: string[] = [];
  const reattach: string[] = [];
  const expire: string[] = [];
  let next: number | null = null;

  for (const member of members) {
    if (linked.has(member.relay)) {
      if (member.detachedAt !== null) reattach.push(member.sid);

      continue;
    }

    const since = member.detachedAt ?? now;

    if (member.detachedAt === null) detach.push(member.sid);

    if (now - since >= GRACE_MS) {
      expire.push(member.sid);
      continue;
    }

    next = Math.min(next ?? Infinity, since + GRACE_MS);
  }

  return { detach, reattach, expire, next };
}
