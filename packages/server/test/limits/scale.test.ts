import { describe, expect, it } from "vitest";

import { planRelays, TARGET_SESSIONS } from "../../src/objects/pool/scale.ts";
import { pickRelay } from "../../src/shared/topology/topology.ts";

const loads = (...sessions: readonly number[]) => new Map(sessions.map((count, index) => [`relay:weur:${index}`, count]));

describe("planRelays", () => {
  it("starts at the seed and stays there under light load", () => {
    expect(planRelays("weur", 0, loads()).map((member) => [member.id, member.state, member.locationHint])).toEqual([
      ["relay:weur:0", "active", "weur"],
      ["relay:weur:1", "active", "weur"],
    ]);
    expect(planRelays("weur", 2, loads(10, 20))).toHaveLength(2);
  });

  it("adds relays before the average reaches the target", () => {
    const half = TARGET_SESSIONS / 2;

    // 90% each: below the target, but the headroom asks for a third.
    expect(planRelays("weur", 2, loads(0.9 * TARGET_SESSIONS, 0.9 * TARGET_SESSIONS))).toHaveLength(3);
    expect(planRelays("weur", 2, loads(half, half))).toHaveLength(2);
  });

  it("turns full relays draining so new sessions go to the others", () => {
    const members = planRelays("weur", 3, loads(TARGET_SESSIONS, 10, 10));

    expect(members.map((member) => member.state)).toEqual(["draining", "active", "active"]);

    const picked = new Set(Array.from({ length: 200 }, (_, index) => pickRelay(members.map((member) => ({ ...member, joinedAt: 0 })), `sid-${index}`)));

    expect(picked).toEqual(new Set(["relay:weur:1", "relay:weur:2"]));
  });

  it("never shrinks, and adds one when every relay is full", () => {
    expect(planRelays("weur", 5, loads(1, 1))).toHaveLength(5);

    const members = planRelays("weur", 2, loads(TARGET_SESSIONS, TARGET_SESSIONS));

    expect(members.map((member) => member.state)).toEqual(["draining", "draining", "active"]);
  });
});
