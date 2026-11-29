import { describe, expect, it } from "vitest";

import { applyOp } from "../../src/objects/channel/ops/index.ts";
import { Replica } from "../../src/objects/relay/channels/replica.ts";
import type { User } from "../../src/wire/events.ts";
import type { ChannelOp } from "../../src/wire/ops.ts";
import { MemoryStore } from "../support/memory-store.ts";

const user = (nick: string): User => ({ nick, user: `~${nick}`, host: "h", realname: nick, account: null });
let ids = 0;

function apply(store: MemoryStore, sid: string, op: ChannelOp) {
  ids += 1;

  return applyOp({ store, now: 5_000, folded: "#c", id: `e${ids}` }, { sid, relay: "r1", op });
}

function channel(): MemoryStore {
  const store = new MemoryStore();

  apply(store, "a", { kind: "join", name: "#c", user: user("a"), key: null });
  apply(store, "b", { kind: "join", name: "#c", user: user("b"), key: null });

  return store;
}

describe("mode op", () => {
  it("normalizes limits, ignores no-op flags, always applies -k (like Ergo) and hides the key from non-members", () => {
    const store = channel();

    const { items } = apply(store, "a", {
      kind: "mode",
      changes: [
        { add: true, mode: "l", arg: "05" },
        { add: true, mode: "n", arg: null },
        { add: false, mode: "k", arg: null },
        { add: true, mode: "k", arg: "pw" },
      ],
    });

    expect(items.map((item) => item.event)).toMatchObject([{ kind: "mode", changes: [{ add: true, mode: "l", arg: "5" }, { add: false, mode: "k", arg: "*" }, { add: true, mode: "k", arg: "pw" }] }]);
    expect(apply(store, "x", { kind: "mode", changes: [] }).reply).toMatchObject({ numerics: [{ numeric: "324", params: ["#c", "+ntlk", "5"] }, { numeric: "329", params: ["#c", "5"] }] });
    expect(apply(store, "b", { kind: "mode", changes: [] }).reply).toMatchObject({ numerics: [{ params: ["#c", "+ntlk", "5", "pw"] }, {}] });
  });

  it("caps lists at MAXLIST with 478 and refuses e and I listings to non-ops", () => {
    const store = channel();
    const changes = Array.from({ length: 101 }, (_, index) => ({ add: true, mode: "b", arg: `n${index}` }));
    const { items, reply } = apply(store, "a", { kind: "mode", changes });

    expect(items[0]?.event).toMatchObject({ kind: "mode" });
    expect(reply).toMatchObject({ numerics: [{ numeric: "478", params: ["#c", "b", "Channel list is full"] }] });
    expect(apply(store, "b", { kind: "mode", changes: [{ add: true, mode: "e", arg: null }] }).reply).toMatchObject({
      numerics: [{ numeric: "482", params: ["#c", "You're not channel operator"] }],
    });
  });
});

describe("relay replica", () => {
  it("applies prefix changes and kicks so NAMES stays right", () => {
    const store = channel();
    const replica = new Replica({ name: "#c", seq: store.seq(), topic: null, members: store.members() }, "r1");

    for (const item of apply(store, "a", { kind: "mode", changes: [{ add: true, mode: "v", arg: "B" }, { add: false, mode: "o", arg: "a" }] }).items) replica.apply(item);

    expect(replica.view().members.map((member) => [member.user.nick, member.modes])).toEqual([["a", ""], ["b", "v"]]);

    const store2 = channel();
    const replica2 = new Replica({ name: "#c", seq: store2.seq(), topic: null, members: store2.members() }, "r1");

    for (const item of apply(store2, "a", { kind: "kick", nick: "b", reason: "bye" }).items) expect(replica2.apply(item).has("b")).toBe(true);

    expect(replica2.view().members.map((member) => member.sid)).toEqual(["a"]);
  });
});
