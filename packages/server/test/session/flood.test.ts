import { describe, expect, it } from "vitest";

import { FLOOD_BURST, FLOOD_LINES_PER_SECOND, FloodBucket } from "../../src/session/input/flood.ts";
import { register, settle, TestNetwork } from "../support/network.ts";

describe("FloodBucket", () => {
  it("allows the burst, then refills at the steady rate", () => {
    const bucket = new FloodBucket(0);

    for (let line = 0; line < FLOOD_BURST; line += 1) expect(bucket.take(0)).toBe(true);

    expect(bucket.take(0)).toBe(false);
  });

  it("never trips at the steady rate", () => {
    const bucket = new FloodBucket(0);
    const gap = 1000 / FLOOD_LINES_PER_SECOND;

    for (let line = 0; line < 10 * FLOOD_BURST; line += 1) expect(bucket.take(line * gap)).toBe(true);
  });
});

describe("flood control", () => {
  it("disconnects a client that floods with Excess Flood, and its channels see the quit", async () => {
    const network = new TestNetwork();
    const flooder = network.connect();
    const watcher = network.connect();

    await register(flooder, "flooder");
    await register(watcher, "watcher");
    flooder.transport.input("JOIN #pool");
    await settle();
    watcher.transport.input("JOIN #pool");
    await settle();
    watcher.transport.take();

    flooder.transport.input(...Array.from({ length: FLOOD_BURST + 10 }, (_, index) => `PRIVMSG #pool :spam ${index}`));
    await settle();

    const sent = flooder.transport.take();

    expect(flooder.transport.isClosed).toBe(true);
    expect(flooder.transport.closeReason).toBe("Excess Flood");
    expect(sent.at(-1)).toMatch(/^ERROR :Excess Flood$/);
    expect(watcher.transport.take().at(-1)).toMatch(/^:flooder!\S+ QUIT :Excess Flood$/);
  });
});
