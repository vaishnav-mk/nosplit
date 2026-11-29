import { describe, expect, it } from "vitest";

import { Outbox, TICK_MS } from "../../src/objects/channel/delivery/outbox.ts";
import { ChannelLinks } from "../../src/objects/relay/channels/links.ts";
import type { ChannelFrame } from "../../src/wire/frames.ts";

describe("channel outbox", () => {
  it("sends each relay its frames in order, one batch per tick", () => {
    const sent: [string, readonly string[]][] = [];
    const deferred: [() => void, number][] = [];
    const outbox = new Outbox({ relays: () => ["r1", "r2"], send: (relay, frames) => sent.push([relay, frames]), defer: (flush, ms) => deferred.push([flush, ms]) });

    outbox.push(null, "A");
    outbox.push(new Set(["r1"]), "B");
    outbox.settle(1000);
    expect(sent.splice(0)).toEqual([
      ["r1", ["A", "B"]],
      ["r2", ["A"]],
    ]);

    outbox.push(null, "C");
    outbox.settle(1003);
    outbox.push(null, "D");
    outbox.settle(1004);
    expect(sent).toEqual([]);
    expect(deferred.map(([, ms]) => ms)).toEqual([TICK_MS - 3]);
    outbox.push(null, "E");
    outbox.settle(1010);
    expect(sent.splice(0)).toEqual([
      ["r1", ["C", "D", "E"]],
      ["r2", ["C", "D", "E"]],
    ]);
    deferred[0]?.[0]();
    expect(sent).toEqual([]);
  });
});

describe("relay link", () => {
  it("takes a batch frame as its frames in order", async () => {
    let socket: EventTarget | null = null;

    const links = new ChannelLinks({
      name: "relay:x:0",
      open: () => {
        const fake = Object.assign(new EventTarget(), {
          accept: () => undefined,
          close: () => undefined,
          send: (data: string) => {
            const { id } = JSON.parse(data);
            const batch: ChannelFrame = { t: "batch", frames: [{ t: "snapshot", view: { name: "#c", seq: 3, topic: null, members: [] } }, { t: "reply", id, reply: { ok: true, replay: [] } }] };

            fake.dispatchEvent(Object.assign(new Event("message"), { data: JSON.stringify(batch) }));
          },
        });

        socket = fake;

        return Promise.resolve(fake);
      },
      deliver: () => undefined,
      has: () => true,
    });

    expect(await links.op("#c", "a", { kind: "part", reason: null })).toEqual({ ok: true, replay: [] });
    expect(socket).not.toBeNull();
    expect(links.replica("#c")?.seq).toBe(3);
  });
});
