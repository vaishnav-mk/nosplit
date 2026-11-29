// Runs in Node (not live): it needs node:tls for a real client, and only this tsconfig has Node types.
import { once } from "node:events";
import { connect } from "node:tls";

import { describe, expect, it } from "vitest";

import { TcpTransport } from "../../src/transport/tcp.ts";
import { sniff } from "../../src/transport/tls.ts";
import { CERT, rawPair, TLS } from "./raw.ts";

const PEER = { ip: "192.0.2.7", port: 6697 };

async function firstLines(transport: TcpTransport, count: number): Promise<string[]> {
  const lines: string[] = [];

  for await (const line of transport.lines()) {
    lines.push(line);

    if (lines.length === count) break;
  }

  return lines;
}

describe("sniff", () => {
  it("passes plain IRC through untouched, peeked bytes first", async () => {
    const raw = rawPair();
    const closed = once(raw.client, "close");

    raw.client.write("NICK alice\r\nUSER a 0 * :A\r\n");

    const socket = await sniff({ ...raw.server, close: async () => void raw.client.destroy() }, TLS);

    expect(socket?.secure).toBe(false);

    if (socket === null) return;

    const transport = new TcpTransport(socket, PEER);

    expect(transport.secure).toBe(false);
    expect(await firstLines(transport, 2)).toEqual(["NICK alice", "USER a 0 * :A"]);
    transport.close("done");
    await closed;
  });

  it("terminates TLS and marks the transport secure", async () => {
    const raw = rawPair();
    const client = connect({ socket: raw.client, servername: "irc.test", ca: CERT });

    client.on("error", () => undefined);

    const socket = await sniff({ ...raw.server, close: async () => void raw.client.destroy() }, TLS);

    await once(client, "secureConnect");
    expect(client.authorized).toBe(true);
    expect(socket?.secure).toBe(true);

    if (socket === null) return;

    const transport = new TcpTransport(socket, PEER);
    const reply = once(client, "data");

    client.write("CAP LS 302\r\nNICK bob\r\n");
    expect(await firstLines(transport, 2)).toEqual(["CAP LS 302", "NICK bob"]);
    transport.send(":irc.test NOTICE * :hello over tls");
    expect(String((await reply)[0])).toBe(":irc.test NOTICE * :hello over tls\r\n");
    expect(transport.secure).toBe(true);
    transport.close("done");
    await transport.closed;
  });

  it("hangs up on a TLS client when no certificate is configured", async () => {
    const raw = rawPair();
    const client = connect({ socket: raw.client, servername: "irc.test" });
    let hungUp = false;

    client.on("error", () => undefined);

    const socket = await sniff(
      {
        ...raw.server,
        close: async () => {
          hungUp = true;
          raw.client.destroy();
        },
      },
      null,
    );

    expect(socket).toBeNull();
    expect(hungUp).toBe(true);
  });

  it("hangs up when the handshake fails", async () => {
    const raw = rawPair();
    // Only AES-CBC suites: hunter2 offers none of them.
    const client = connect({ socket: raw.client, servername: "irc.test", ca: CERT, ciphers: "ECDHE-ECDSA-AES128-SHA", maxVersion: "TLSv1.2" });

    client.on("error", () => undefined);

    const socket = await sniff({ ...raw.server, close: async () => void raw.client.destroy() }, TLS);

    expect(socket).toBeNull();
  });

  it("hangs up on a client that leaves before sending anything", async () => {
    const raw = rawPair();

    raw.client.end();

    expect(await sniff({ ...raw.server, close: async () => void raw.client.destroy() }, TLS)).toBeNull();
  });
});
