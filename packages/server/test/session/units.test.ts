import { describe, expect, it } from "vitest";

import { requestCaps } from "../../src/session/registration/caps.ts";
import { Dedupe } from "../../src/session/output/dedupe.ts";
import { keepalive, PING_AFTER_MS, TIMEOUT_MS } from "../../src/session/input/keepalive.ts";
import { regionOf } from "../../src/shared/topology/regions.ts";
import { pickRelay, relayMembers } from "../../src/shared/topology/topology.ts";

describe("session helpers", () => {
  it("pings once after 90 s idle and times out at 240 s", () => {
    expect(keepalive(PING_AFTER_MS - 1, false)).toBe("idle");
    expect(keepalive(PING_AFTER_MS, false)).toBe("ping");
    expect(keepalive(PING_AFTER_MS, true)).toBe("idle");
    expect(keepalive(TIMEOUT_MS, true)).toBe("timeout");
  });

  it("forgets the oldest ids past capacity", () => {
    const dedupe = new Dedupe(2);

    expect([dedupe.first("a"), dedupe.first("a"), dedupe.first("b"), dedupe.first("c"), dedupe.first("a")]).toEqual([true, false, true, true, true]);
  });

  it("applies CAP REQ atomically", () => {
    expect(requestCaps(new Set(["server-time"]), "-server-time echo-message")).toEqual(new Set(["echo-message"]));
    expect(requestCaps(new Set(), "echo-message bogus")).toBeNull();
  });
});

describe("placement", () => {
  it("maps colos to the nine regions", () => {
    expect([regionOf("SIN"), regionOf("NRT"), regionOf("LHR"), regionOf("SJC"), regionOf(null)]).toEqual(["apac", "apac", "weur", "wnam", "enam"]);
  });

  it("spreads sids over active relays and sticks per sid", () => {
    const members = relayMembers("weur", 2).map((member) => ({ ...member, joinedAt: 0 }));
    const picks = new Set(Array.from({ length: 50 }, (_, index) => pickRelay(members, `sid-${index}`)));

    expect(picks).toEqual(new Set(["relay:weur:0", "relay:weur:1"]));
    expect(pickRelay(members, "x")).toBe(pickRelay(members, "x"));
  });
});
