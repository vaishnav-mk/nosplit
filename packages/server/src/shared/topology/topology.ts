import type { TopologyMember, TopologyMemberInput, TopologyMemberState } from "durability/experimental";

import { REGIONS, type Region } from "./regions.ts";

// Active relays take new sessions; draining ones keep theirs and take no more.
export const MemberState = { Active: "active", Draining: "draining" } as const satisfies Record<string, TopologyMemberState>;

export type MemberState = (typeof MemberState)[keyof typeof MemberState];

// Relays per region until Pool publishes a snapshot; Pool starts from the same count, so the two agree.
export const SEED_RELAYS = 2;

export function relayName(region: Region, index: number): string {
  return `relay:${region}:${index}`;
}

export function relayGroup(region: Region): string {
  return `relays:${region}`;
}

export function topologyKey(prefix: string, group: string): string {
  return `${prefix}/topology/${group}`;
}

export function regionOfGroup(group: string): Region | null {
  return REGIONS.find((region) => relayGroup(region) === group) ?? null;
}

export function relayMembers(region: Region, count: number): readonly TopologyMemberInput[] {
  return Array.from({ length: count }, (_, index) => ({ id: relayName(region, index), state: MemberState.Active, locationHint: region }));
}

// FNV-1a: a stable spread of session ids over relays.
function hash(value: string): number {
  let result = 0x811c9dc5;

  for (let index = 0; index < value.length; index += 1) result = Math.imul(result ^ value.charCodeAt(index), 0x01000193);

  return result >>> 0;
}

export function pickRelay(members: readonly TopologyMember[], sid: string): string | null {
  const active = members.filter((member) => member.state === MemberState.Active);

  return active[hash(sid) % Math.max(active.length, 1)]?.id ?? null;
}
