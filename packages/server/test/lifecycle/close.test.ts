import { describe, expect, it } from "vitest";

import type { Link, LinkEvents } from "../../src/session/uplink/link.ts";
import { Session } from "../../src/session/core/session.ts";
import { TcpTransport } from "../../src/transport/tcp.ts";
import type { ByteSocket } from "../../src/transport/tls.ts";
import type { ReplyOf, RequestKind } from "../../src/wire/frames.ts";
import { SERVER } from "../support/network.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 2));

// Stands in for hunter2 over a Workers socket: writes and closes take a moment, and `wire` says what got out, in order.
class SlowSocket implements ByteSocket {
  readonly secure = true;
  readonly wire: string[] = [];
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
  #input: ReadableStreamDefaultController<Uint8Array> | undefined;
  #closed = false;
  #inputOpen = true;

  constructor() {
    this.readable = new ReadableStream({
      start: (controller) => {
        this.#input = controller;
      },
    });
    this.writable = new WritableStream({
      write: async (chunk) => {
        await later();

        if (this.#closed) throw new Error("socket closed");

        this.wire.push(decoder.decode(chunk));
      },
      close: async () => {
        this.#endInput();
        await later();
        this.wire.push("close_notify");
      },
    });
  }

  async close(): Promise<void> {
    this.#endInput();
    await later();
    this.#closed = true;
    this.wire.push("FIN");
  }

  // Like hunter2, the plaintext side ends as soon as a close starts, before anything is flushed.
  #endInput(): void {
    if (this.#inputOpen) this.#input?.close();

    this.#inputOpen = false;
  }

  type(text: string): void {
    this.#input?.enqueue(encoder.encode(text));
  }
}

// SAFETY: the sessions here only send quit, whose reply is { ok: true }.
const link: Link = { request: <K extends RequestKind>() => Promise.resolve({ ok: true } as ReplyOf<K>), close: () => undefined };

interface Running {
  readonly socket: SlowSocket;
  readonly transport: TcpTransport;
  readonly events: Promise<LinkEvents>;
  // The connect() handler: Workers drops the socket once it returns, so nothing may reach the wire after this marker.
  readonly handler: Promise<number>;
}

function running(): Running {
  const socket = new SlowSocket();
  const transport = new TcpTransport(socket, { ip: "192.0.2.9", port: 6667 });
  const events = Promise.withResolvers<LinkEvents>();

  const session = new Session(transport, {
    sid: "sid1",
    host: "cloaked.test",
    server: SERVER,
    connect: (linked) => {
      events.resolve(linked);

      return Promise.resolve(link);
    },
  });

  return { socket, transport, events: events.promise, handler: session.run().then(() => socket.wire.push("handler returned")) };
}

describe("closing a TCP session", () => {
  it("returns from the handler only after ERROR, close_notify and FIN on QUIT", async () => {
    const { socket, handler } = running();

    socket.type("QUIT :bye\r\n");
    await handler;
    expect(socket.wire.slice(-4)).toEqual(["ERROR :Quit: bye\r\n", "close_notify", "FIN", "handler returned"]);
  });

  it("does the same on KILL", async () => {
    const { socket, events, handler } = running();
    const from = { nick: "op", user: "op", host: "h", realname: "r", account: null };

    (await events).event({ t: "event", channel: null, seq: 0, event: { kind: "kill", id: "kill:1", at: 0, sid: "sid0", from, reason: "bye" } });
    await handler;
    expect(socket.wire.slice(-4)).toEqual(["ERROR :Killed (op (bye))\r\n", "close_notify", "FIN", "handler returned"]);
  });

  it("does the same on Excess Flood", async () => {
    const { socket, handler } = running();

    socket.type("PING :x\r\n".repeat(120));
    await handler;
    expect(socket.wire.slice(-4)).toEqual(["ERROR :Excess Flood\r\n", "close_notify", "FIN", "handler returned"]);
  });

  it("closes the socket before the handler returns on Max SendQ exceeded", async () => {
    const { socket, transport, handler } = running();

    for (let line = 0; line < 400; line += 1) transport.send(`NOTICE * :${"x".repeat(400)}`);

    await handler;
    expect(transport.closeReason).toBe("Max SendQ exceeded");
    expect(socket.wire.slice(-2)).toEqual(["FIN", "handler returned"]);
  });
});
