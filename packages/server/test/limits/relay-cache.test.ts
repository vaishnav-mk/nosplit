import { describe, expect, it } from "vitest";

import { Cached } from "../../src/objects/relay/sessions/cached.ts";
import { stillHolds } from "../../src/objects/relay/sessions/routes.ts";

describe("Cached", () => {
  it("shares one load between concurrent callers and reuses a fresh answer", async () => {
    let loads = 0;
    const cache = new Cached<number>(() => 10_000);

    const load = async () => {
      loads += 1;

      return loads;
    };

    expect(await Promise.all([cache.get(load, 0), cache.get(load, 0)])).toEqual([1, 1]);
    expect(await cache.get(load, Date.now())).toBe(1);
    expect(loads).toBe(1);
  });

  it("reloads every time when the ttl for an answer is zero", async () => {
    let loads = 0;
    const cache = new Cached<number>((value) => (value >= 3 ? 60_000 : 0));

    const load = async () => {
      loads += 1;

      return loads;
    };

    expect(await cache.get(load, Date.now())).toBe(1);
    expect(await cache.get(load, Date.now())).toBe(2);
    expect(await cache.get(load, Date.now())).toBe(3);
    expect(await cache.get(load, Date.now())).toBe(3);
  });
});

describe("DM routes", () => {
  it("delivers a routed DM only to the session that still holds the nick", () => {
    expect(stillHolds("alice", "Alice")).toBe(true);
    // alice became bob after another relay cached her route: the DM to alice must miss and re-resolve.
    expect(stillHolds("bob", "alice")).toBe(false);
    expect(stillHolds(null, "alice")).toBe(false);
    expect(stillHolds(undefined, "alice")).toBe(false);
    // KILL and INVITE deliveries name no nick.
    expect(stillHolds("bob", undefined)).toBe(true);
  });
});
