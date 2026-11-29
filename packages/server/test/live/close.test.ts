// Runs in Node (not live): TcpTransport over hunter2, with Node's TLS client on the other end. Session can't be
// imported under Node types, so the handler here reads lines the way Session.run does; ../close.test.ts runs the real one.
import { once } from "node:events";
import { connect, type TLSSocket } from "node:tls";

import { describe, expect, it } from "vitest";

import { TcpTransport } from "../../src/transport/tcp.ts";
import { sniff } from "../../src/transport/tls.ts";
import { CERT, rawPair, recordTypes, TLS, type RawPair } from "./raw.ts";

const ALERT = 21;
const APPLICATION_DATA = 23;

interface Connected {
  readonly raw: RawPair;
  readonly client: TLSSocket;
  readonly transport: TcpTransport;
  // Settles like the connect() handler: when the reader is done. Then the runtime drops the socket.
  readonly handler: Promise<void>;
  // Everything the client decrypted.
  readonly chunks: Buffer[];
  readonly clientEnded: Promise<unknown>;
  readonly errors: Error[];
}

function received(chunks: readonly Buffer[]): string {
  return Buffer.concat(chunks).toString();
}

// Like Session.run: answers PING, and on QUIT (or a flood) sends ERROR, closes and stops reading.
async function handle(transport: TcpTransport): Promise<void> {
  for await (const line of transport.lines()) {
    if (line.startsWith("PING")) transport.send(":irc.test PONG irc.test ready");

    if (line.startsWith("QUIT")) {
      transport.send("ERROR :Quit: bye");
      transport.close("Quit: bye");
      break;
    }
  }
}

async function connected(): Promise<Connected> {
  const raw = rawPair();
  const client = connect({ socket: raw.client, servername: "irc.test", ca: CERT });
  const errors: Error[] = [];
  const chunks: Buffer[] = [];
  const secure = once(client, "secureConnect");
  const clientEnded = once(client, "end");

  client.on("error", (error) => errors.push(error));
  client.on("data", (chunk: Buffer) => chunks.push(chunk));

  const socket = await sniff(raw.server, TLS);

  await secure;

  if (socket === null) throw new Error("handshake failed");

  const transport = new TcpTransport(socket, { ip: "192.0.2.9", port: 6667 });
  const handler = handle(transport).then(raw.kill);

  client.write("PING :ready\r\n");

  while (!received(chunks).includes("PONG")) await new Promise((resolve) => setTimeout(resolve, 5));

  return { raw, client, transport, handler, chunks, clientEnded, errors };
}

// Our close_notify is the last record before the TCP close, and the client ended cleanly.
async function expectCloseNotify(connection: Connected): Promise<void> {
  await connection.handler;
  await connection.clientEnded;
  expect(recordTypes(connection.raw.wire).at(-1)).toBe(ALERT);
  expect(connection.errors).toEqual([]);
}

describe("TLS close", () => {
  it("sends ERROR then close_notify when the reader closes and stops (QUIT, Excess Flood)", async () => {
    const connection = await connected();

    connection.client.write("QUIT :bye\r\n");
    await expectCloseNotify(connection);
    expect(received(connection.chunks)).toMatch(/ERROR :Quit: bye\r\n$/);
  });

  it("sends close_notify when the close comes while the reader waits (KILL, ping timeout)", async () => {
    const connection = await connected();

    connection.transport.send("ERROR :Killed (op (bye))");
    connection.transport.close("Killed (op (bye))");
    await expectCloseNotify(connection);
    expect(received(connection.chunks)).toMatch(/ERROR :Killed \(op \(bye\)\)\r\n$/);
  });

  it("sends close_notify after Max SendQ exceeded", async () => {
    const connection = await connected();

    for (let line = 0; line < 400; line += 1) connection.transport.send(`NOTICE * :${"x".repeat(400)}`);

    await expectCloseNotify(connection);
    expect(connection.transport.closeReason).toBe("Max SendQ exceeded");
  });

  it("closes the socket in bounded time when close_notify can't be flushed", async () => {
    const connection = await connected();

    connection.raw.stall();

    for (let line = 0; line < 400; line += 1) connection.transport.send(`NOTICE * :${"x".repeat(400)}`);

    await connection.handler;
    expect(connection.transport.closeReason).toBe("Max SendQ exceeded");
    expect(recordTypes(connection.raw.wire).at(-1)).toBe(APPLICATION_DATA);
  });
});
