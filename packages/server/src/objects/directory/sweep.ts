import { log } from "../../shared/log.ts";

// A user shard checks every this often that its users' relays still have their sessions.
export const SWEEP_MS = 60_000;

// One user index row: the held nick (folded), its session, and the relay that session lives on.
export interface IndexRow {
  readonly folded: string;
  readonly sid: string;
  readonly relay: string;
}

export interface SweepPlan {
  // Absent this time: expire on the next sweep if still absent.
  readonly suspects: readonly string[];
  // Absent on two sweeps in a row: a session caught reattaching is back within seconds, a ghost is not.
  readonly expire: readonly IndexRow[];
}

export interface SweepHost {
  rows(): readonly IndexRow[];
  // The sids a relay no longer has. Throws when the relay can't say (old code, overload).
  absent(relay: string, sids: readonly string[]): Promise<readonly string[]>;
  // Asks the nick object to give the nick up; true when the row can go.
  expire(row: IndexRow): Promise<boolean>;
  drop(row: IndexRow): void;
  readonly suspects: readonly string[];
  remember(suspects: readonly string[]): void;
}

// Sids grouped by relay: one batch question per relay, however many of its users the shard holds.
export function byRelay(rows: readonly IndexRow[]): Map<string, string[]> {
  const grouped = new Map<string, string[]>();

  for (const row of rows) grouped.set(row.relay, [...(grouped.get(row.relay) ?? []), row.sid]);

  return grouped;
}

export function planSweep(rows: readonly IndexRow[], absent: ReadonlySet<string>, suspects: ReadonlySet<string>): SweepPlan {
  const missing = rows.filter((row) => absent.has(row.sid));

  return {
    suspects: missing.flatMap((row) => (suspects.has(row.sid) ? [] : [row.sid])),
    expire: missing.filter((row) => suspects.has(row.sid)),
  };
}

// One sweep of a user shard: ask each relay about its sessions, expire users missing twice in a row.
export async function sweep(host: SweepHost): Promise<number> {
  const rows = host.rows();
  const absent = new Set<string>();

  await Promise.all(
    byRelay(rows)
      .entries()
      .map(async ([relay, sids]) => {
        const gone = await host.absent(relay, sids).catch(() => []);

        for (const sid of gone) absent.add(sid);
      }),
  );

  const plan = planSweep(rows, absent, new Set(host.suspects));

  host.remember(plan.suspects);

  await Promise.all(
    plan.expire.map(async (row) => {
      if (await host.expire(row).catch(() => false)) host.drop(row);
    }),
  );

  if (plan.expire.length > 0 || plan.suspects.length > 0) log("directory_sweep", { rows: rows.length, suspects: plan.suspects.length, expired: plan.expire.length });

  return rows.length;
}
