import { describe, expect, it } from "vitest";

import { applyOp } from "../../src/objects/channel/ops/index.ts";
import type { ChannelStore } from "../../src/objects/channel/store/store.ts";
import { GRACE_MS, planSweep } from "../../src/objects/channel/delivery/sweep.ts";
import { Replica } from "../../src/objects/relay/channels/replica.ts";
import type { User } from "../../src/wire/events.ts";
import type { ChannelOp } from "../../src/wire/ops.ts";
import { MemoryStore } from "../support/memory-store.ts";

const user = (nick: string): User => ({ nick, user: `~${nick}`, host: "h", realname: nick, account: null });
let ids = 0;

const apply = (store: ChannelStore, sid: string, op: ChannelOp, relay = "r1") => {
  ids += 1;

  return applyOp({ store, now: 1000, folded: "#c", id: `e${ids}` }, { sid, relay, op });
};

const join = (store: ChannelStore, sid: string, key: string | null = null) => apply(store, sid, { kind: "join", name: "#C", user: user(sid), key });

describe("channel ops", () => {
  it("creates the channel for the first joiner with +o and default modes", () => {
    const store = new MemoryStore();
    const { items } = join(store, "a");

    expect(items.map((item) => item.seq)).toEqual([1]);
    expect(store.member("a")?.modes).toBe("o");
    expect(store.setting("modes")).toBe("nt");
    join(store, "b");
    expect(store.member("b")?.modes).toBe("");
  });

  it("checks the key and forgets settings when the channel empties", () => {
    const store = new MemoryStore();

    join(store, "a");
    store.set("key", "secret");
    expect(join(store, "b", "wrong").reply).toEqual({ ok: false, numeric: "475", params: ["#C", "Cannot join channel (+k)"] });
    expect(join(store, "b", "secret").reply.ok).toBe(true);
    apply(store, "a", { kind: "part", reason: null });
    apply(store, "b", { kind: "quit", id: "quit:b", reason: "bye" });
    expect(store.setting("key")).toBeNull();
    expect(store.seq()).toBe(4);
  });

  it("replays missed events on attach and moves the member to the new relay", () => {
    const store = new MemoryStore();

    join(store, "a");
    join(store, "b");
    apply(store, "b", { kind: "message", from: user("b"), command: "PRIVMSG", text: "missed", tags: [] });

    const { reply } = apply(store, "a", { kind: "attach", user: user("a"), seq: 1 }, "r2");

    expect(reply.ok && reply.replay.map((item) => item.event.kind)).toEqual(["join", "message"]);
    expect(store.member("a")?.relay).toBe("r2");
    expect(apply(store, "z", { kind: "attach", user: user("z"), seq: 0 }).reply.ok).toBe(false);
  });
});

describe("sweep", () => {
  it("detaches members of unlinked relays and quits them after the grace period", () => {
    const members = [
      { sid: "a", relay: "r1", user: user("a"), modes: "", joinedAt: 0, detachedAt: null },
      { sid: "b", relay: "r2", user: user("b"), modes: "", joinedAt: 0, detachedAt: null },
      { sid: "c", relay: "r2", user: user("c"), modes: "", joinedAt: 0, detachedAt: 0 },
      { sid: "d", relay: "r1", user: user("d"), modes: "", joinedAt: 0, detachedAt: 5 },
    ];

    const plan = planSweep(members, new Set(["r1"]), GRACE_MS);

    expect(plan).toEqual({ detach: ["b"], reattach: ["d"], expire: ["c"], next: 2 * GRACE_MS });
  });
});

describe("replica", () => {
  it("delivers to local members before and after each event", () => {
    const replica = new Replica({ name: "#c", seq: 1, topic: null, members: [] }, "r1");
    const at = 0;
    const from = user("a");

    expect(replica.apply({ seq: 2, event: { kind: "join", id: "1", at, sid: "a", from, channel: "#c", modes: "o", relay: "r1" } })).toEqual(new Set(["a"]));
    replica.apply({ seq: 3, event: { kind: "join", id: "2", at, sid: "b", from: user("b"), channel: "#c", modes: "", relay: "r2" } });
    expect(replica.apply({ seq: 4, event: { kind: "part", id: "3", at, sid: "a", from, channel: "#c", reason: null } })).toEqual(new Set(["a"]));
    expect(replica.local.size).toBe(0);
    replica.adopt("b");
    expect([...replica.local]).toEqual(["b"]);
    expect(replica.view().seq).toBe(4);
  });
});
