import type { TopologyMemberInput } from "durability/experimental";

import type { Region } from "../../shared/topology/regions.ts";
import { MemberState, relayName, SEED_RELAYS } from "../../shared/topology/topology.ts";

// Sessions per relay before new sessions go elsewhere. Where a relay saturates is in docs/notes/scale.md.
export const TARGET_SESSIONS = 500;

// Relays are added before the average reaches the target: a ramp outruns the report and KV delays.
const HEADROOM = 1.25;

// The relay group for a region's reported loads (relay name -> sessions). It never shrinks: removing a relay
// needs draining first. A relay at the target turns draining: it keeps its sessions, new ones go to the others.
export function planRelays(region: Region, current: number, loads: ReadonlyMap<string, number>): readonly TopologyMemberInput[] {
  const total = loads.values().reduce((sum, sessions) => sum + sessions, 0);
  const full = (index: number): boolean => (loads.get(relayName(region, index)) ?? 0) >= TARGET_SESSIONS;
  const count = Math.max(current, SEED_RELAYS, Math.ceil((total * HEADROOM) / TARGET_SESSIONS));
  const fullCount = Array.from({ length: count }, (_, index) => index).filter(full).length;
  // Uneven loads can fill every relay before the average does; one more keeps somewhere to go.
  const size = fullCount === count ? count + 1 : count;

  return Array.from({ length: size }, (_, index) => ({
    id: relayName(region, index),
    state: full(index) ? MemberState.Draining : MemberState.Active,
    locationHint: region,
  }));
}
