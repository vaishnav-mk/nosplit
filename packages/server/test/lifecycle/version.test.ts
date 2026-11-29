import { afterEach, describe, expect, it, vi } from "vitest";

import { Session } from "../../src/session/core/session.ts";
import { RequestTimeout, SocketLink } from "../../src/session/uplink/link.ts";
import { ChannelLinks } from "../../src/objects/relay/channels/links.ts";
import { answer } from "../../src/objects/relay/handlers/answer.ts";
import type { RelayCore } from "../../src/objects/relay/handlers/handlers.ts";
import { RESTART_COOLDOWN_MS, REQUEST_TIMEOUT_MS, shouldRestart } from "../../src/shared/net/version.ts";
import { MemoryTransport } from "../../src/transport/memory.ts";
import type { SessionFrame } from "../../src/wire/frames.ts";
import { SERVER, settle } from "../support/network.ts";

// A relay socket that swallows every request: a relay on old code that never answers.
class SilentSocket extends EventTarget<WebSocketEventMap> {
  accept(): void {}

  send(): void {}

  close(): void {}
}

async function silentLink(): Promise<SocketLink> {
  return new SocketLink(new SilentSocket(), { event: () => undefined, closed: () => undefined }, { sid: "s", relay: "r", dial: 0 });
}

// A relay that doesn't know the kind of the request it gets: a newer session reaching older code.
class OlderRelaySocket extends EventTarget<WebSocketEventMap> {
  // SAFETY: an unknown kind fails before answer touches anything but the relay's name.
  readonly #core = { name: "relay:old" } as RelayCore;

  accept(): void {}

  send(data: string): void {
    const frame: SessionFrame = { ...JSON.parse(data), kind: "future" };

    void answer(this.#core, "sid1", frame).then((reply) => this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(reply) })));
  }

  close(): void {}
}

describe("shouldRestart", () => {
  it("restarts only for a strictly higher wire version", () => {
    expect(shouldRestart(1, "2", null, 0)).toBe(true);
    expect(shouldRestart(1, "1", null, 0)).toBe(false);
    expect(shouldRestart(2, "1", null, 0)).toBe(false);
    expect(shouldRestart(1, null, null, 0)).toBe(false);
    expect(shouldRestart(1, "garbage", null, 0)).toBe(false);
  });

  it("ignores anything but a plain integer", () => {
    expect(shouldRestart(1, "2026-11-29T10:05:00.000Z v-new", null, 0)).toBe(false);
    expect(shouldRestart(1, "3.5", null, 0)).toBe(false);
  });

  it("waits out the cooldown after a restart that came back on old code", () => {
    expect(shouldRestart(1, "2", 1000, 1000 + RESTART_COOLDOWN_MS - 1)).toBe(false);
    expect(shouldRestart(1, "2", 1000, 1000 + RESTART_COOLDOWN_MS)).toBe(true);
  });
});

describe("a request kind the relay doesn't know", () => {
  it("is answered with a fail frame", async () => {
    // SAFETY: as above, the unknown kind never reaches a handler.
    const core = { name: "relay:old" } as RelayCore;
    // A kind from a newer session, as it arrives in JSON.
    const frame: SessionFrame = JSON.parse('{"t":"req","id":7,"kind":"future","body":{}}');

    expect(await answer(core, "sid1", frame)).toEqual({ t: "fail", id: 7, error: "InvariantError: unknown request kind future" });
  });

  it("reaches the client as 263", async () => {
    const transport = new MemoryTransport();

    const session = new Session(transport, {
      sid: "sid1",
      host: "cloaked.test",
      server: SERVER,
      connect: async () => new SocketLink(new OlderRelaySocket(), { event: () => undefined, closed: () => undefined }, { sid: "sid1", relay: "r", dial: 0 }),
    });

    const done = session.run();

    transport.input("NICK alice");
    await settle();

    expect(transport.take()).toEqual([":irc.test 263 * NICK :Please wait a while and try again."]);

    transport.end();
    await done;
  });
});

describe("request timeout", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fails a request the relay never answers", async () => {
    vi.useFakeTimers();

    const reply = (await silentLink()).request("list", {});
    const failed = expect(reply).rejects.toBeInstanceOf(RequestTimeout);

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await failed;
  });

  it("answers the client with 263 instead of hanging the session", async () => {
    vi.useFakeTimers();

    const transport = new MemoryTransport();
    const session = new Session(transport, { sid: "sid1", host: "cloaked.test", server: SERVER, connect: silentLink });
    const done = session.run();

    transport.input("NICK alice", "PING :still-here");
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);

    // presence: a timed-out claim is sent once more before the client hears anything.
    expect(transport.take()).toEqual([]);

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);

    expect(transport.take()).toEqual([":irc.test 263 * NICK :Please wait a while and try again.", ":irc.test PONG irc.test still-here"]);

    transport.end();
    await vi.advanceTimersByTimeAsync(3000);
    await done;
  });
});

describe("an event kind the relay can't apply", () => {
  it("is dropped, and the link keeps delivering", async () => {
    const socket = new EventTarget();
    const push = (frame: string) => socket.dispatchEvent(Object.assign(new Event("message"), { data: frame }));
    const delivered: string[] = [];

    const links = new ChannelLinks({
      name: "relay:x:0",
      open: async () => Object.assign(socket, { accept: () => undefined, send: () => undefined, close: () => undefined }),
      deliver: (_sids, frame) => delivered.push(frame.t === "event" ? frame.event.kind : frame.t),
      has: () => true,
    });

    void links.op("#c", "a", { kind: "part", reason: null }).catch(() => undefined);
    await settle();

    const from = { nick: "a", user: "~a", host: "h", realname: "a", account: null };

    push(JSON.stringify({ t: "snapshot", view: { name: "#c", seq: 0, topic: null, members: [{ sid: "a", relay: "relay:x:0", user: from, modes: "", joinedAt: 0 }] } }));
    // From a newer channel, as it arrives in JSON.
    push(JSON.stringify({ t: "event", item: { seq: 1, event: { kind: "future", id: "e1", at: 0, sid: "a", from } } }));
    push(JSON.stringify({ t: "event", item: { seq: 2, event: { kind: "topic", id: "e2", at: 0, sid: "a", from, channel: "#c", topic: "hi" } } }));

    expect(delivered).toEqual(["topic"]);
    expect(links.replica("#c")?.view().topic?.text).toBe("hi");
  });
});
