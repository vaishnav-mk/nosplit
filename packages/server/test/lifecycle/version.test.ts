import { afterEach, describe, expect, it, vi } from "vitest";

import { Session } from "../../src/session/core/session.ts";
import { RequestTimeout, SocketLink } from "../../src/session/uplink/link.ts";
import { RESTART_COOLDOWN_MS, REQUEST_TIMEOUT_MS, shouldRestart, versionTag } from "../../src/shared/net/version.ts";
import { MemoryTransport } from "../../src/transport/memory.ts";
import { SERVER } from "../support/network.ts";

const OWN: WorkerVersionMetadata = { id: "v-own", tag: "", timestamp: "2026-11-29T10:00:00.000Z" };
const NEWER = versionTag({ id: "v-new", tag: "", timestamp: "2026-11-29T10:05:00.000Z" });
const OLDER = versionTag({ id: "v-old", tag: "", timestamp: "2026-11-29T09:55:00.000Z" });

// A relay socket that swallows every request: a relay on old code that never answers.
class SilentSocket extends EventTarget<WebSocketEventMap> {
  accept(): void {}

  send(): void {}

  close(): void {}
}

async function silentLink(): Promise<SocketLink> {
  return new SocketLink(new SilentSocket(), { event: () => undefined, closed: () => undefined }, { sid: "s", relay: "r", dial: 0 });
}

describe("shouldRestart", () => {
  it("restarts only for a strictly newer version", () => {
    expect(shouldRestart(OWN, NEWER, null, 0)).toBe(true);
    expect(shouldRestart(OWN, OLDER, null, 0)).toBe(false);
    expect(shouldRestart(OWN, versionTag(OWN), null, 0)).toBe(false);
    expect(shouldRestart(OWN, null, null, 0)).toBe(false);
    expect(shouldRestart(OWN, "garbage", null, 0)).toBe(false);
  });

  it("waits out the cooldown after a restart that came back on old code", () => {
    expect(shouldRestart(OWN, NEWER, 1000, 1000 + RESTART_COOLDOWN_MS - 1)).toBe(false);
    expect(shouldRestart(OWN, NEWER, 1000, 1000 + RESTART_COOLDOWN_MS)).toBe(true);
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
