import { migrate } from "durability";
import { describe, expect, it } from "vitest";

import { login, registerAccount } from "../../src/objects/account/records.ts";
import { invites, readList } from "../../src/objects/channel/modes/lists.ts";
import { SqlStore } from "../../src/objects/channel/store/sql-store.ts";
import { jsonSetting } from "../../src/objects/channel/store/store.ts";
import { putUser, USERS_MIGRATIONS, whoUsers } from "../../src/objects/directory/users.ts";
import { attachmentOf } from "../../src/objects/relay/sessions/attachment.ts";
import { TopicSchema } from "../../src/wire/events.ts";
import { memoryStorage } from "../support/accounts.ts";
import { MemoryStore } from "../support/memory-store.ts";
import { sqliteStorage } from "../support/sqlite.ts";

const user = (nick: string) => ({ nick, user: `~${nick}`, host: "h", realname: nick, account: null });
const message = (id: string) => ({ kind: "message", id, at: 1, sid: "a", from: user("a"), command: "PRIVMSG", target: "#c", text: "hi", tags: [] });

describe("channel rows other code wrote", () => {
  it("skips a member whose user fails its schema, and keeps the row", () => {
    const { storage, db } = sqliteStorage();
    const store = new SqlStore(storage);

    store.put({ sid: "good", relay: "r", user: user("good"), modes: "", joinedAt: 1, detachedAt: null });
    db.prepare("INSERT INTO members (sid, relay, nick, user, modes, joined_at) VALUES ('bad', 'r', 'bad', ?, '', 0)").run(JSON.stringify({ nick: 7 }));

    expect(store.members().map((member) => member.sid)).toEqual(["good"]);
    expect(store.member("bad")).toBeNull();
    expect(store.memberByNick("bad")).toBeNull();
    expect(db.prepare("SELECT count(*) AS n FROM members").get()).toEqual({ n: 2 });
  });

  it("skips history events it can't read, and keeps the rows", () => {
    const { storage, db } = sqliteStorage();
    const store = new SqlStore(storage);
    const plant = db.prepare("INSERT INTO history (seq, event) VALUES (?, ?)");

    plant.run(1, JSON.stringify({ ...message("m1"), kind: "future" }));
    // The json_extract indexes refuse malformed JSON, so only a wrong-shaped event can get in.
    plant.run(2, JSON.stringify({ seq: "two" }));
    plant.run(3, JSON.stringify({ ...message("m3"), tags: "none" }));
    plant.run(4, JSON.stringify(message("m4")));

    expect(store.since(0, 10).map((item) => item.seq)).toEqual([4]);
    expect(store.messages({ after: 0, before: 10, limit: 10, newest: false }).map((item) => item.seq)).toEqual([4]);
    expect(db.prepare("SELECT count(*) AS n FROM history").get()).toEqual({ n: 4 });
  });

  it("reads an unreadable topic, list or invite setting as absent and leaves it", () => {
    const store = new MemoryStore();

    store.set("topic", JSON.stringify({ text: "t" }));
    store.set("list:b", JSON.stringify([{ mask: "*!*@h" }]));
    store.set("invites", "{not json");

    expect(jsonSetting(store, "topic", TopicSchema)).toBeNull();
    expect(readList(store, "b")).toEqual([]);
    expect(invites(store)).toEqual([]);
    expect(store.setting("list:b")).toBe(JSON.stringify([{ mask: "*!*@h" }]));
  });
});

describe("user index rows other code wrote", () => {
  it("leaves an owner it can't read out of WHO, and keeps the row", () => {
    const { storage, sql, db } = sqliteStorage();

    migrate(storage, USERS_MIGRATIONS);
    putUser(sql, { sid: "s1", relay: "r", user: user("good"), since: 0, registered: true });
    db.prepare("INSERT INTO users (folded, sid, owner, registered, invisible, oper) VALUES ('bad', 's2', ?, 1, 0, 0)").run(JSON.stringify({ sid: "s2" }));

    expect(whoUsers(sql, "*").map((owner) => owner.sid)).toEqual(["s1"]);
    expect(db.prepare("SELECT count(*) AS n FROM users").get()).toEqual({ n: 2 });
  });
});

describe("account records other code wrote", () => {
  it("fails a login on a record it can't read, and never overwrites it on register", async () => {
    const storage = memoryStorage();

    storage.put("record", { name: "x" });
    storage.put("failures", { count: "many" });

    expect(await login(storage, "pw", 0)).toEqual({ ok: false, reason: "failed" });
    expect(await registerAccount(storage, "x", "pw", 0)).toEqual({ ok: false, reason: "exists" });
    expect(storage.get("record")).toEqual({ name: "x" });
  });
});

describe("relay socket attachments other code wrote", () => {
  const socket = (stored: Record<string, string | number>) => attachmentOf("sid1", { deserializeAttachment: () => stored });

  it("reads one it can't read as a session with no nick under the socket's sid", () => {
    expect(socket({ sid: "sid1", nick: 5 })).toEqual({ sid: "sid1", nick: null });
  });

  it("keeps a valid one as stored, newer fields included", () => {
    expect(socket({ sid: "sid1", nick: "a", future: 1 })).toEqual({ sid: "sid1", nick: "a", future: 1 });
  });
});
