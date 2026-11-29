import { afterEach, describe, expect, it, vi } from "vitest";

import type { Link, LinkEvents } from "../../src/session/uplink/link.ts";
import { Session } from "../../src/session/core/session.ts";
import { MemoryTransport } from "../../src/transport/memory.ts";
import type { Hello, ReplyOf, RequestKind, RequestOf } from "../../src/wire/frames.ts";
import { SERVER, settle } from "../support/network.ts";

type Answer = (kind: RequestKind, body: RequestOf<RequestKind>) => Promise<ReplyOf<RequestKind>>;

const LUSERS = { users: 1, invisible: 0, unregistered: 0, opers: 0, channels: 0, max: 1 };

// A relay that answers registration's requests; `answer` sees each one first and may fail it.
function relay(answer: Answer): (events: LinkEvents) => Promise<Link> {
  return async () => ({
    // SAFETY: answer replies to each kind with that kind's reply.
    request: (kind, body) => answer(kind, body) as Promise<ReplyOf<typeof kind>>,
    close: () => undefined,
  });
}

async function standard(kind: RequestKind): Promise<ReplyOf<RequestKind>> {
  if (kind === "lusers") return LUSERS;

  return kind === "monitor" ? { online: [] } : { ok: true };
}

describe("registration over a relay that restarts", () => {
  it("sends a claim the relay dropped once more instead of answering 263", async () => {
    let nicks = 0;
    const transport = new MemoryTransport();

    const connect = relay(async (kind) => {
      if (kind === "nick" && (nicks += 1) === 1) throw new Error("relay link closed");

      return standard(kind);
    });

    const session = new Session(transport, { sid: "s1", host: "h", server: SERVER, connect });
    const done = session.run();

    transport.input("NICK alice", "USER alice 0 * :Alice");
    await settle();

    const lines = transport.take();

    expect(nicks).toBe(2);
    expect(lines.some((line) => line.includes(" 263 "))).toBe(false);
    expect(lines[0]).toMatch(/ 001 alice /);

    transport.end();
    await done;
  });
});

describe("reattach", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("relinks a session that holds a nick and no channels, with its registration and MONITOR list", async () => {
    vi.useFakeTimers();

    const hellos: Hello[] = [];
    const links: LinkEvents[] = [];

    const answer = relay(async (kind, body) => {
      if (kind === "hello") {
        // SAFETY: a hello request's body is a Hello.
        hellos.push(body as Hello);
      }

      return standard(kind);
    });

    const transport = new MemoryTransport();

    const session = new Session(transport, {
      sid: "s1",
      host: "h",
      server: SERVER,
      connect: (events) => {
        links.push(events);

        return answer(events);
      },
    });

    const done = session.run();

    transport.input("NICK alice", "USER alice 0 * :Alice", "MONITOR + bob");
    await vi.advanceTimersByTimeAsync(10);
    links.at(-1)?.closed();
    await vi.advanceTimersByTimeAsync(1500);

    expect(hellos).toMatchObject([{ sid: "s1", registered: true, monitor: ["bob"], channels: [] }]);
    expect(hellos[0]?.user?.nick).toBe("alice");

    transport.end();
    await vi.advanceTimersByTimeAsync(3000);
    await done;
  });
});
