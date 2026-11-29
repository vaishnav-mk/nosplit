import { describe, expect, it } from "vitest";

import { Fanout } from "../../src/objects/channel/delivery/fanout.ts";
import { applyOp } from "../../src/objects/channel/ops/index.ts";
import { ChannelLinks } from "../../src/objects/relay/channels/links.ts";
import { sweepOrphans } from "../../src/objects/relay/channels/relink.ts";
import { Replica } from "../../src/objects/relay/channels/replica.ts";
import type { Member, User } from "../../src/wire/events.ts";
import type { ChannelFrame, LinkFrame } from "../../src/wire/frames.ts";
import type { ChannelOp } from "../../src/wire/ops.ts";
import { MemoryStore } from "../support/memory-store.ts";
import { settle } from "../support/network.ts";

const user = (nick: string): User => ({ nick, user: `~${nick}`, host: "h", realname: nick, account: null });
const member = (sid: string, relay: string): Member => ({ sid, relay, user: user(sid), modes: "", joinedAt: 0 });

// The relay's end of a channel link: records sent ops, answers each with an accepted reply.
class FakeLink extends EventTarget {
  readonly sent: LinkFrame[] = [];
  closed = false;

  accept(): void {}

  close(): void {
    this.closed = true;
  }

  send(data: string): void {
    const frame: LinkFrame = JSON.parse(data);

    this.sent.push(frame);
    this.push({ t: "reply", id: frame.id, reply: { ok: true, replay: [] } });
  }

  push(frame: ChannelFrame): void {
    this.dispatchEvent(Object.assign(new Event("message"), { data: JSON.stringify(frame) }));
  }
}

describe("relay links after the channel drops them", () => {
  it("reattaches members still connected and quits the ones whose sessions left", async () => {
    const sockets: FakeLink[] = [];
    const connected = new Set(["a"]);

    const links = new ChannelLinks({
      name: "relay:x:0",
      open: () => {
        const socket = new FakeLink();

        sockets.push(socket);

        return Promise.resolve(socket);
      },
      deliver: () => undefined,
      has: connected.has.bind(connected),
    });

    const first = links.op("#big", "a", { kind: "part", reason: null });

    await settle();
    sockets[0]?.push({ t: "snapshot", view: { name: "#big", seq: 5, topic: null, members: [member("a", "relay:x:0"), member("b", "relay:x:0")] } });
    await first;
    sockets[0]?.dispatchEvent(Object.assign(new Event("close"), { code: 1006 }));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await settle();

    expect(sockets[1]?.sent.map((frame) => [frame.sid, frame.op.kind])).toEqual([
      ["a", "attach"],
      ["b", "quit"],
    ]);
  });

  it("closes a link once no member of this relay is left in it", async () => {
    const sockets: FakeLink[] = [];

    const links = new ChannelLinks({
      name: "relay:x:0",
      open: () => Promise.resolve(sockets[sockets.push(new FakeLink()) - 1] ?? new FakeLink()),
      deliver: () => undefined,
      has: () => true,
    });

    await links.op("#c", "a", { kind: "part", reason: null });
    sockets[0]?.push({ t: "snapshot", view: { name: "#c", seq: 1, topic: null, members: [member("z", "relay:y:0")] } });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(sockets[0]?.closed).toBe(true);
    expect(links.size).toBe(0);
  });
});

describe("quit from a relay the member left", () => {
  it("is ignored, so a session that reattached elsewhere stays", () => {
    const store = new MemoryStore();

    const op = (sid: string, relay: string, kind: "join" | "attach" | "quit") =>
      applyOp(
        { store, now: 0, folded: "#c", id: `${kind}${relay}` },
        { sid, relay, op: kind === "join" ? { kind, name: "#c", user: user(sid), key: null } : kind === "attach" ? { kind, user: user(sid), seq: 0 } : { kind, id: `quit:${sid}`, reason: "gone" } },
      );

    op("a", "r1", "join");
    op("a", "r2", "attach");
    expect(op("a", "r1", "quit").items).toEqual([]);
    expect(store.member("a")?.relay).toBe("r2");
    expect(op("a", "r2", "quit").items).toHaveLength(1);
  });

  it("drops a member that moved to another relay from the old relay's local set", () => {
    const replica = new Replica({ name: "#c", seq: 0, topic: null, members: [member("a", "r1")] }, "r1");

    expect(replica.local.has("a")).toBe(true);
    replica.put(member("a", "r2"));
    expect(replica.local.has("a")).toBe(false);
  });
});

describe("auditorium fan-out at the channel", () => {
  it("sends unprivileged presence to relays with ops only, resyncs a relay that gains one, trims its snapshot", () => {
    const store = new MemoryStore();
    const sent: [string, string][] = [];

    const fanout = new Fanout(
      {
        send: (relays, data) => sent.push([relays === null ? "*" : [...relays].sort().join(","), JSON.parse(data).t]),
        view: () => ({ name: "#a", seq: store.seq(), topic: null, members: store.members(), modes: store.setting("modes") ?? "" }),
      },
      store,
    );

    const run = (sid: string, relay: string, op: ChannelOp) => {
      const subject = store.member(sid);
      const modes = store.setting("modes") ?? "";
      const { items } = applyOp({ store, now: 0, folded: "#a", id: `${sid}${op.kind}${sent.length}` }, { sid, relay, op });

      fanout.publish(items, subject, modes);
    };

    const join = (sid: string, relay: string) => run(sid, relay, { kind: "join", name: "#a", user: user(sid), key: null });

    join("op", "r1");
    run("op", "r1", { kind: "mode", changes: [{ add: true, mode: "u", arg: null }] });
    join("a", "r2");
    join("b", "r3");
    run("b", "r3", { kind: "message", from: user("b"), command: "PRIVMSG", text: "hi", tags: [] });
    expect(sent.splice(0)).toEqual([["*", "event"], ["*", "event"], ["r1,r2", "event"], ["r1,r3", "event"], ["*", "event"]]);
    expect(fanout.snapshot("r2").members.map((m) => m.sid)).toEqual(["op", "a"]);

    run("op", "r1", { kind: "mode", changes: [{ add: true, mode: "v", arg: "b" }] });
    expect(sent.splice(0)).toEqual([["*", "event"], ["r3", "snapshot"]]);
    expect(fanout.snapshot("r3").members).toHaveLength(3);

    run("a", "r2", { kind: "quit", id: "quit:a", reason: "bye" });
    run("op", "r1", { kind: "mode", changes: [{ add: false, mode: "u", arg: null }] });
    expect(sent.splice(0)).toEqual([["r1,r2,r3", "event"], ["*", "event"], ["*", "snapshot"]]);
  });
});

describe("relay orphan sweep", () => {
  it("quits a local member whose session is gone on the second check, and spares one that came back", () => {
    const ops: string[] = [];
    const sender = { op: (channel: string, sid: string, op: ChannelOp) => (ops.push(`${channel} ${sid} ${op.kind}`), Promise.resolve({ ok: true as const, replay: [] })) };
    const host = { name: "relay:x:0", open: () => Promise.reject(new Error("unused")), deliver: () => undefined, has: (sid: string) => sid === "here" };
    const replica = new Replica({ name: "#c", seq: 0, topic: null, members: [member("here", "relay:x:0"), member("gone", "relay:x:0"), member("back", "relay:x:0")] }, "relay:x:0");

    const first = sweepOrphans(sender, host, [["#c", replica]], new Set());

    expect([...first]).toEqual(["gone", "back"]);
    expect(ops).toEqual([]);
    sweepOrphans(sender, { ...host, has: (sid) => sid !== "gone" }, [["#c", replica]], first);
    expect(ops).toEqual(["#c gone quit"]);
  });
});
