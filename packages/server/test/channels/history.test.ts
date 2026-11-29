import { describe, expect, it } from "vitest";

import { queryHistory } from "../../src/objects/channel/store/history.ts";
import type { NetworkEvent, User } from "../../src/wire/events.ts";
import type { HistoryQuery } from "../../src/wire/ircv3.ts";
import { MemoryStore } from "../support/memory-store.ts";
import { register, settle, TestNetwork } from "../support/network.ts";

const alice: User = { nick: "alice", user: "~a", host: "h", realname: "A", account: null };

// m0..m9 at 1000, 2000, ... ms, with a JOIN and a STATUSMSG mixed in that history never returns.
function store(): MemoryStore {
  const history = new MemoryStore();

  history.append({ kind: "join", id: "j", at: 500, sid: "a", from: alice, channel: "#c", modes: "", relay: "r" });

  for (let index = 0; index < 10; index += 1) {
    const event: NetworkEvent = { kind: "message", id: `m${index}`, at: (index + 1) * 1000, sid: "a", from: alice, command: "PRIVMSG", target: "#c", text: `${index}`, tags: [] };

    history.append(event);

    if (index === 4) history.append({ ...event, id: "ops", text: "ops only", to: ["b"] });
  }

  return history;
}

const ids = (query: HistoryQuery) => queryHistory(store(), query).map((item) => item.event.id);
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => `m${from + index}`);
const at = (index: number) => ({ at: (index + 1) * 1000 });

describe("queryHistory", () => {
  it("answers LATEST, BEFORE and AFTER by msgid and timestamp, excluding the bound", () => {
    expect(ids({ kind: "latest", after: null, limit: 20 })).toEqual(range(0, 10));
    expect(ids({ kind: "latest", after: null, limit: 5 })).toEqual(range(5, 10));
    expect(ids({ kind: "latest", after: { msgid: "m4" }, limit: 20 })).toEqual(range(5, 10));
    expect(ids({ kind: "latest", after: at(4), limit: 20 })).toEqual(range(5, 10));
    expect(ids({ kind: "before", bound: { msgid: "m6" }, limit: 20 })).toEqual(range(0, 6));
    expect(ids({ kind: "before", bound: at(6), limit: 2 })).toEqual(range(4, 6));
    expect(ids({ kind: "after", bound: { msgid: "m3" }, limit: 20 })).toEqual(range(4, 10));
    expect(ids({ kind: "after", bound: at(3), limit: 3 })).toEqual(range(4, 7));
    expect(ids({ kind: "after", bound: { msgid: "gone" }, limit: 3 })).toEqual([]);
  });

  it("answers AROUND centred on the bound and BETWEEN from the first bound towards the second", () => {
    expect(ids({ kind: "around", bound: { msgid: "m7" }, limit: 1 })).toEqual(["m7"]);
    expect(ids({ kind: "around", bound: { msgid: "m7" }, limit: 3 })).toEqual(range(6, 9));
    expect(ids({ kind: "around", bound: at(7), limit: 3 })).toEqual(range(6, 9));
    expect(ids({ kind: "between", from: { msgid: "m0" }, to: { msgid: "m9" }, limit: 20 })).toEqual(range(1, 9));
    expect(ids({ kind: "between", from: { msgid: "m9" }, to: { msgid: "m0" }, limit: 20 })).toEqual(range(1, 9));
    expect(ids({ kind: "between", from: at(0), to: at(9), limit: 3 })).toEqual(range(1, 4));
    expect(ids({ kind: "between", from: at(9), to: at(0), limit: 3 })).toEqual(range(6, 9));
  });
});

describe("CHATHISTORY", () => {
  it("replays a channel's messages in a chathistory batch, own ones included, and refuses non-members", async () => {
    const network = new TestNetwork();
    const a = network.connect();
    const b = network.connect();

    await register(a, "alice", ["batch", "server-time", "message-tags", "draft/chathistory"]);
    await register(b, "bob");
    a.transport.input("JOIN #room", "PRIVMSG #room :one", "PRIVMSG #room :two");
    await settle();
    a.transport.take();

    a.transport.input("CHATHISTORY LATEST #room * 1", "CHATHISTORY BEFORE #room timestamp=bogus 1");
    b.transport.input("CHATHISTORY LATEST #room * 10");
    await settle();

    const [start = "", line = "", end = "", fail] = a.transport.take();
    const id = start.split(" ")[2]?.slice(1) ?? "";

    expect(start).toBe(`:irc.test BATCH +${id} chathistory #room`);
    expect(line).toMatch(new RegExp(`^@msgid=\\S+;time=\\S+;batch=${id} :alice!~alice@cloaked.test PRIVMSG #room two$`));
    expect(end).toBe(`:irc.test BATCH -${id}`);
    expect(fail).toBe(":irc.test FAIL CHATHISTORY INVALID_PARAMS BEFORE :Invalid parameters");
    expect(b.transport.take()).toEqual([":irc.test FAIL CHATHISTORY INVALID_TARGET LATEST #room :Messages could not be retrieved"]);
  });

  it("labels a reply that is one batch on its BATCH line and marks the end of history", async () => {
    const network = new TestNetwork();
    const a = network.connect();

    await register(a, "alice", ["batch", "labeled-response", "draft/chathistory"]);
    a.transport.input("JOIN #room", "PRIVMSG #room :one");
    await settle();
    a.transport.take();
    a.transport.input("@label=q CHATHISTORY LATEST #room * 10");
    await settle();

    const [start = "", line, end] = a.transport.take();
    const id = start.split(" ")[3]?.slice(1) ?? "";

    expect(start).toBe(`@draft/chathistory-end;label=q :irc.test BATCH +${id} chathistory #room`);
    expect([line, end]).toEqual([`@batch=${id} :alice!~alice@cloaked.test PRIVMSG #room one`, `:irc.test BATCH -${id}`]);
  });
});
