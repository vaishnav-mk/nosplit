import { describe, expect, it } from "vitest";

import { readLinkFrame } from "../../src/objects/channel/ops/failed.ts";
import { ChannelLinks } from "../../src/objects/relay/channels/links.ts";
import { answer } from "../../src/objects/relay/handlers/answer.ts";
import type { RelayCore } from "../../src/objects/relay/handlers/handlers.ts";
import { SocketLink } from "../../src/session/uplink/link.ts";
import type { RelayFrame } from "../../src/wire/frames.ts";
import { settle } from "../support/network.ts";

const from = { nick: "a", user: "~a", host: "h", realname: "a", account: null };
const message = (id: string) => ({ kind: "message", id, at: 1, sid: "a", from, command: "PRIVMSG", target: "#c", text: "hi", tags: [] });

// Either end of a link: delivers raw text as if from the peer.
class FakeSocket extends EventTarget {
  accept(): void {}

  close(): void {}

  send(): void {}

  push(data: string): void {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }
}

describe("a session request the relay can't read", () => {
  // SAFETY: a request that fails its schema never reaches a handler, so nothing but the name is touched.
  const core = { name: "relay:x:0" } as RelayCore;

  it("fails with a wrong-shaped body before any handler runs", async () => {
    const frame = JSON.stringify({ t: "req", id: 3, kind: "op", body: { channel: "#c", op: { kind: "join", name: "#c" } } });

    expect(await answer(core, "s", frame)).toEqual({ t: "fail", id: 3, error: "Error: unreadable op request" });
  });

  it("is not answered without an id, or when it isn't JSON", async () => {
    expect(await answer(core, "s", JSON.stringify({ t: "req", kind: "counts", body: {} }))).toBeNull();
    expect(await answer(core, "s", "{not json")).toBeNull();
  });

  it("passes with fields from a newer session", async () => {
    // SAFETY: the counts handler only calls counts().
    const counting = { name: "relay:x:0", counts: async () => ({ users: 1, channels: 2 }) } as RelayCore;
    const frame = JSON.stringify({ t: "req", id: 4, kind: "counts", body: { future: true } });

    expect(await answer(counting, "s", frame)).toEqual({ t: "reply", id: 4, body: { users: 1, channels: 2 } });
  });
});

describe("relay frames the session can't read", () => {
  const link = (events: RelayFrame[]) => {
    const socket = new FakeSocket();
    const uplink = new SocketLink(socket, { event: (frame) => void events.push(frame), closed: () => undefined }, { sid: "s", relay: "r", dial: 0 });

    return { socket, uplink };
  };

  it("fails the request when the reply doesn't fit its kind", async () => {
    const { socket, uplink } = link([]);
    const reply = uplink.request("counts", {});

    socket.push(JSON.stringify({ t: "reply", id: 1, body: { users: "many" } }));
    await expect(reply).rejects.toThrow("unreadable counts reply from the relay");
  });

  it("drops an event of an unknown kind and still delivers known ones", () => {
    const events: RelayFrame[] = [];
    const { socket } = link(events);

    socket.push(JSON.stringify({ t: "event", channel: "#c", seq: 1, event: { ...message("m1"), kind: "future" } }));
    socket.push("{not json");
    socket.push(JSON.stringify({ t: "event", channel: "#c", seq: 2, event: message("m2") }));
    expect(events.map((frame) => frame.t === "event" && frame.event.id)).toEqual(["m2"]);
  });

  it("still fails a request on a fail frame", async () => {
    const { socket, uplink } = link([]);
    const reply = uplink.request("counts", {});

    socket.push(JSON.stringify({ t: "fail", id: 1, error: "nope" }));
    await expect(reply).rejects.toThrow("nope");
  });
});

describe("channel frames the relay can't read", () => {
  const setup = () => {
    const sockets: FakeSocket[] = [];
    const delivered: RelayFrame[] = [];

    const links = new ChannelLinks({
      name: "relay:x:0",
      open: () => Promise.resolve(sockets[sockets.push(new FakeSocket()) - 1] ?? new FakeSocket()),
      deliver: (_sids, frame) => delivered.push(frame),
      has: () => true,
    });

    const snapshot = { t: "snapshot", view: { name: "#c", seq: 0, topic: null, members: [{ sid: "a", relay: "relay:x:0", user: from, modes: "", joinedAt: 0 }] } };

    return { sockets, delivered, links, snapshot };
  };

  it("fails the op at once when its reply has the wrong shape", async () => {
    const { sockets, links } = setup();
    const op = links.op("#c", "a", { kind: "part", reason: null });

    await settle();
    sockets[0]?.push(JSON.stringify({ t: "reply", id: 1, reply: { ok: "yes" } }));
    await expect(op).rejects.toThrow("unreadable reply from channel #c");
  });

  it("drops only the frame it can't read from a batch, and keeps a newer peer's extra fields", async () => {
    const { sockets, delivered, links, snapshot } = setup();
    const op = links.op("#c", "a", { kind: "part", reason: null });

    await settle();

    const frames = [snapshot, { t: "event", item: { seq: 1, event: { ...message("m1"), kind: "future" } } }, { t: "event", item: { seq: 2, event: { ...message("m2"), future: 7 } } }];

    sockets[0]?.push(JSON.stringify({ t: "batch", frames: [...frames, { t: "reply", id: 1, reply: { ok: true, replay: [] } }] }));
    expect(await op).toEqual({ ok: true, replay: [] });
    expect(delivered).toEqual([{ t: "event", channel: "#c", seq: 2, event: { ...message("m2"), future: 7 } }]);
  });

  it("drops replay events it can't read and keeps the rest of the reply", async () => {
    const { sockets, links, snapshot } = setup();
    const op = links.op("#c", "a", { kind: "attach", user: from, seq: 0 });

    await settle();
    sockets[0]?.push(JSON.stringify(snapshot));

    const replay = [{ seq: 1, event: { ...message("m1"), kind: "future" } }, { seq: 2, event: message("m2") }];

    sockets[0]?.push(JSON.stringify({ t: "reply", id: 1, reply: { ok: true, replay } }));
    expect(await op).toEqual({ ok: true, replay: [{ seq: 2, event: message("m2") }] });
  });
});

describe("link frames the channel can't read", () => {
  it("answers an op kind from a newer relay with 400", () => {
    const read = readLinkFrame(JSON.stringify({ t: "op", id: 9, sid: "a", op: { kind: "future" } }), "#c");

    expect(read).toEqual({ ok: false, answer: { t: "reply", id: 9, reply: { ok: false, numeric: "400", params: ["FUTURE", "Could not process the request"] } } });
  });

  it("answers a wrong-shaped message with 400 naming its command", () => {
    const op = { kind: "message", from, command: "PRIVMSG", text: "hi", tags: "none" };
    const read = readLinkFrame(JSON.stringify({ t: "op", id: 2, sid: "a", op }), "#c");

    expect(read).toEqual({ ok: false, answer: { t: "reply", id: 2, reply: { ok: false, numeric: "400", params: ["PRIVMSG", "Could not process the request"] } } });
  });

  it("has nothing to answer without an id", () => {
    expect(readLinkFrame(JSON.stringify({ t: "op", sid: "a", op: { kind: "part", reason: null } }), "#c")).toEqual({ ok: false, answer: null });
  });

  it("reads a known op", () => {
    const frame = { t: "op", id: 1, sid: "a", op: { kind: "part", reason: null } };

    expect(readLinkFrame(JSON.stringify(frame), "#c")).toEqual({ ok: true, frame });
  });
});
