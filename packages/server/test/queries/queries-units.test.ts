import { describe, expect, it } from "vitest";

import { listFilter } from "../../src/commands/queries/elist.ts";
import { parseWhoOptions } from "../../src/commands/queries/whox.ts";
import { matchesWho } from "../../src/objects/directory/match.ts";
import { applyOp } from "../../src/objects/channel/ops/index.ts";
import { Replica } from "../../src/objects/relay/channels/replica.ts";
import type { User } from "../../src/wire/events.ts";
import { MemoryStore } from "../support/memory-store.ts";

const user: User = { nick: "Evan", user: "~ev", host: "cloak.example", realname: "Evan Real", account: null };

const entries = [
  { name: "#chan1", users: 1, topic: "" },
  { name: "#chan2", users: 2, topic: "" },
];

const names = (param: string) => entries.flatMap((entry) => (listFilter(param)(entry) ? [entry.name] : []));

describe("ELIST", () => {
  it("filters by mask, negated mask and user count", () => {
    expect(names("")).toEqual(["#chan1", "#chan2"]);
    expect(names("*an1")).toEqual(["#chan1"]);
    expect(names("#CHAN2")).toEqual(["#chan2"]);
    expect(names("!*an1")).toEqual(["#chan2"]);
    expect(names(">1")).toEqual(["#chan2"]);
    expect(names("<2")).toEqual(["#chan1"]);
    expect(names("<1")).toEqual([]);
    expect(names("#ch*,>1")).toEqual(["#chan2"]);
    expect(names("C<5")).toEqual(["#chan1", "#chan2"]);
  });
});

describe("WHO", () => {
  it("parses flags, WHOX fields and token", () => {
    expect(parseWhoOptions("")).toEqual({ opers: false, fields: null, token: "" });
    expect(parseWhoOptions("o")).toEqual({ opers: true, fields: null, token: "" });
    expect(parseWhoOptions("o%tn,123")).toEqual({ opers: true, fields: "tn", token: "123" });
  });

  it("matches masks against nick, user, host, realname or the full source", () => {
    expect(matchesWho("*", user)).toBe(true);
    expect(matchesWho("eva*", user)).toBe(true);
    expect(matchesWho("*real", user)).toBe(true);
    expect(matchesWho("*.example", user)).toBe(true);
    expect(matchesWho("evan!*@*", user)).toBe(true);
    expect(matchesWho("bob*", user)).toBe(false);
  });
});

describe("away op", () => {
  it("updates the member in the channel and in relay replicas", () => {
    const store = new MemoryStore();
    const ctx = (id: string) => ({ store, now: 5, folded: "#c", id });

    applyOp(ctx("j"), { sid: "s1", relay: "r1", op: { kind: "join", name: "#c", user, key: null } });

    const replica = new Replica({ name: "#c", seq: 1, topic: null, members: store.members() }, "r1");
    const away = { ...user, away: "lunch" };
    const { items } = applyOp(ctx("a"), { sid: "s1", relay: "r1", op: { kind: "away", id: "away:s1:1", user: away } });

    expect(items.map((item) => item.event)).toEqual([{ kind: "away", id: "away:s1:1", at: 5, sid: "s1", from: away }]);
    expect(store.member("s1")?.user.away).toBe("lunch");

    for (const item of items) replica.apply(item);
    expect(replica.view().members[0]?.user.away).toBe("lunch");
  });
});
