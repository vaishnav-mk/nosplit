import type { ModeChange } from "@nosplit/protocol";
import { describe, expect, it } from "vitest";

import { applyOrFail } from "../../src/objects/channel/ops/failed.ts";
import { USER_SHARD_NAMES, userShard } from "../../src/objects/directory/shards.ts";
import { applyOp } from "../../src/objects/channel/ops/index.ts";
import { Replica } from "../../src/objects/relay/channels/replica.ts";
import type { User } from "../../src/wire/events.ts";
import type { ChannelOp } from "../../src/wire/ops.ts";
import { MemoryStore } from "../support/memory-store.ts";

const alice: User = { nick: "alice", user: "~alice", host: "h", realname: "alice", account: null };

describe("a channel op that throws", () => {
  it("is answered with 400 rather than nothing", () => {
    const store = new MemoryStore();
    // An op kind this code doesn't know, like a newer session's op reaching an older channel; it arrives as JSON.
    const op: ChannelOp = JSON.parse('{"kind":"frobnicate"}');

    expect(() => applyOp({ store, now: 0, folded: "#c", id: "e1" }, { sid: "a", relay: "r", op })).toThrow();
    expect(applyOrFail({ store, now: 0, folded: "#c", id: "e1" }, { sid: "a", relay: "r", op })).toEqual({
      items: [],
      reply: { ok: false, numeric: "400", params: ["FROBNICATE", "Could not process the request"] },
    });
  });
});

describe("MODE no-ops, like Ergo", () => {
  it("answers 324 for flags only, stays silent for prefixes and always applies -k and -l", () => {
    const store = new MemoryStore();
    const ctx = (id: string) => ({ store, now: 0, folded: "#c", id });

    const mode = (id: string, changes: readonly ModeChange[]) =>
      applyOp(ctx(id), { sid: "a", relay: "r", op: { kind: "mode", changes } });

    applyOp(ctx("e1"), { sid: "a", relay: "r", op: { kind: "join", name: "#c", user: alice, key: null } });

    expect(mode("e2", [{ add: true, mode: "n", arg: null }]).reply).toMatchObject({ numerics: [{ numeric: "324" }, { numeric: "329" }] });
    expect(mode("e3", [{ add: true, mode: "o", arg: "alice" }])).toEqual({ items: [], reply: { ok: true, replay: [], numerics: [] } });
    expect(mode("e4", [{ add: false, mode: "k", arg: "x" }, { add: false, mode: "l", arg: null }]).items[0]?.event).toMatchObject({
      changes: [
        { add: false, mode: "k", arg: "*" },
        { add: false, mode: "l", arg: null },
      ],
    });
  });
});

describe("relay replica modes", () => {
  it("follows flag mode changes and resets when the channel empties", () => {
    const store = new MemoryStore();
    const ctx = (id: string) => ({ store, now: 0, folded: "#c", id });

    applyOp(ctx("e1"), { sid: "a", relay: "r", op: { kind: "join", name: "#c", user: alice, key: null } });

    const replica = new Replica({ name: "#c", seq: 0, topic: null, members: store.members(), modes: store.setting("modes") ?? "" }, "r");

    const changes = [
      { add: true, mode: "s", arg: null },
      { add: false, mode: "t", arg: null },
      { add: true, mode: "v", arg: "alice" },
    ];

    const { items } = applyOp(ctx("e2"), { sid: "a", relay: "r", op: { kind: "mode", changes } });

    for (const item of items) replica.apply(item);

    expect(replica.view().modes).toBe(store.setting("modes"));
    expect(replica.view().modes).toBe("ns");

    for (const item of applyOp(ctx("e3"), { sid: "a", relay: "r", op: { kind: "part", reason: null } }).items) replica.apply(item);

    expect(replica.view().modes).toBe("nt");
  });
});

describe("user shards", () => {
  it("send a nick to the same shard every time and use all of them", () => {
    const used = new Set(Array.from({ length: 1000 }, (_, index) => userShard(`nick${index}`)));

    expect(userShard("alice")).toBe(userShard("alice"));
    expect([...used].sort()).toEqual([...USER_SHARD_NAMES].sort());
  });
});
