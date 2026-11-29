import { describe, expect, it } from "vitest";

import { applyOp } from "../../src/objects/channel/ops/index.ts";
import { planSweep, sweep, type IndexRow } from "../../src/objects/directory/sweep.ts";
import { missingChannel, republish } from "../../src/objects/relay/handlers/presence.ts";
import { Replica } from "../../src/objects/relay/channels/replica.ts";
import type { User } from "../../src/wire/events.ts";
import type { NickOwner } from "../../src/wire/frames.ts";
import type { ChannelOp } from "../../src/wire/ops.ts";
import { MemoryStore } from "../support/memory-store.ts";

const user = (nick: string, modes?: string): User => ({ nick, user: `~${nick}`, host: "h", realname: nick, account: null, modes });
const row = (folded: string, sid: string, relay = "relay:apac:0"): IndexRow => ({ folded, sid, relay });

describe("ghost sweep", () => {
  it("expires a user only when its relay misses the session on two sweeps in a row", () => {
    const rows = [row("alice", "a"), row("bob", "b")];
    const first = planSweep(rows, new Set(["a"]), new Set());

    expect(first).toEqual({ suspects: ["a"], expire: [] });
    expect(planSweep(rows, new Set(["a"]), new Set(first.suspects))).toEqual({ suspects: [], expire: [row("alice", "a")] });
    // Back on the second look (a reattach after a relay restart): not a ghost.
    expect(planSweep(rows, new Set(), new Set(first.suspects))).toEqual({ suspects: [], expire: [] });
  });

  it("asks each relay once, keeps rows a relay can't answer for, and drops what the nick object gives up", async () => {
    const rows = [row("alice", "a", "r1"), row("bob", "b", "r1"), row("carol", "c", "r2")];
    const asked: string[] = [];
    const dropped: string[] = [];
    let suspects: readonly string[] = ["a", "c"];

    await sweep({
      rows: () => rows,
      absent: async (relay, sids) => {
        asked.push(`${relay}:${sids.join(",")}`);

        if (relay === "r2") throw new Error("old code");

        return ["a"];
      },
      expire: async () => true,
      drop: (gone) => dropped.push(gone.folded),
      get suspects() {
        return suspects;
      },
      remember: (next) => {
        suspects = next;
      },
    });

    expect(asked).toEqual(["r1:a,b", "r2:c"]);
    expect(dropped).toEqual(["alice"]);
    expect(suspects).toEqual([]);
  });
});

describe("reattach", () => {
  it("re-claims the nick on this relay and watches the session's MONITOR list again", async () => {
    const claims: NickOwner[] = [];
    const watches: string[] = [];

    const host = {
      relay: "relay:apac:1",
      claim: async (_nick: string, owner: NickOwner) => claims.push(owner) > 0,
      watch: async (nick: string, sid: string) => {
        watches.push(`${nick}:${sid}`);

        return null;
      },
    };

    await republish(host, "s1", { sid: "s1", user: user("alice"), channels: [], registered: true, monitor: ["bob", "carol"] });

    expect(claims.map(({ sid, relay, registered, user: { nick } }) => ({ sid, relay, registered, nick }))).toEqual([{ sid: "s1", relay: "relay:apac:1", registered: true, nick: "alice" }]);
    expect(watches).toEqual(["bob:s1", "carol:s1"]);
  });
});

describe("channels nobody is in", () => {
  const ops: readonly ChannelOp[] = [
    { kind: "part", reason: null },
    { kind: "message", from: user("alice"), command: "PRIVMSG", text: "hi", tags: [] },
    { kind: "topic", topic: "t" },
    { kind: "mode", changes: [] },
    { kind: "kick", nick: "bob", reason: "r" },
    { kind: "invite", nick: "bob", target: "b" },
    { kind: "history", query: { kind: "latest", after: null, limit: 1 } },
  ];

  it("are answered by the relay exactly as an empty channel object would answer", () => {
    for (const op of ops) {
      const { reply } = applyOp({ store: new MemoryStore(), now: 0, folded: "#gone", id: "e1" }, { sid: "a", relay: "r", op });

      expect(missingChannel(op, "#gone")).toEqual(reply);
    }
  });

  it("still reach the channel object for JOIN", () => {
    expect(missingChannel({ kind: "join", name: "#new", user: user("alice"), key: null }, "#new")).toBeNull();
  });
});

describe("user mode changes in replicas", () => {
  it("reach replicas without a line to clients; an account change still shows", () => {
    const store = new MemoryStore();
    const context = { store, now: 0, folded: "#c", id: "e1" };

    for (const sid of ["a", "b"]) applyOp(context, { sid, relay: "r1", op: { kind: "join", name: "#c", user: user(sid), key: null } });

    const replica = new Replica({ name: "#c", seq: store.seq(), topic: null, members: store.members() }, "r1");
    const { items } = applyOp({ ...context, id: "e2" }, { sid: "b", relay: "r1", op: { kind: "account", id: "acct:b", user: user("b", "i") } });

    expect(items.flatMap((item) => [...replica.apply(item)])).toEqual([]);
    expect(replica.view().members.find((member) => member.sid === "b")?.user.modes).toBe("i");

    const login = applyOp({ ...context, id: "e3" }, { sid: "b", relay: "r1", op: { kind: "account", id: "acct:b2", user: { ...user("b", "i"), account: "bob" } } });

    expect(login.items.flatMap((item) => [...replica.apply(item)]).toSorted()).toEqual(["a", "b"]);
  });
});
