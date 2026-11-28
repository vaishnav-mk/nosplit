import { readFileSync } from "node:fs";
import { Duplex, duplexPair } from "node:stream";
import { connect } from "node:tls";

import { acceptTls } from "../src/index.ts";

import type { ConnectionOptions, TLSSocket } from "node:tls";
import type { TlsConnection, TlsStream } from "../src/index.ts";

export type KeyKind = "p256" | "rsa2048";

export const wasm = new WebAssembly.Module(readFileSync(new URL("../wasm/hunter2.wasm", import.meta.url)));

export function fixture(name: string): string {
  return readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
}

export const certs = { p256: fixture("test-only-p256.cert.pem"), rsa2048: fixture("test-only-rsa2048.cert.pem") };

export const keys = { p256: fixture("test-only-p256.key.pem"), rsa2048: fixture("test-only-rsa2048.key.pem") };

export interface PairOptions {
  readonly key: KeyKind;
  readonly client?: ConnectionOptions;
}

export interface Pair {
  readonly client: TLSSocket;
  readonly server: TlsConnection;
  // Every byte the server put on the wire, in write order.
  readonly wire: Uint8Array[];
}

// A raw socket end for the server side plus the Node duplex the client side talks through.
export interface RawPair {
  readonly server: TlsStream;
  readonly client: Duplex;
  readonly wire: Uint8Array[];
}

export function rawPair(): RawPair {
  const [clientEnd, serverEnd] = duplexPair();
  const web = Duplex.toWeb(serverEnd);
  const wire: Uint8Array[] = [];

  const tap = new TransformStream<Uint8Array, Uint8Array>({
    transform: (chunk, controller) => {
      wire.push(chunk);
      controller.enqueue(chunk);
    },
  });

  void tap.readable.pipeTo(web.writable).catch(() => undefined);

  return { server: { readable: web.readable, writable: tap.writable }, client: clientEnd, wire };
}

export function connectPair(options: PairOptions): Pair {
  const raw = rawPair();
  const server = acceptTls(raw.server, { module: wasm, certificateChain: certs[options.key], privateKey: keys[options.key] });
  const client = connect({ socket: raw.client, servername: "irc.test", ca: certs[options.key], ...options.client });
  client.on("error", () => undefined);

  return { client, server, wire: raw.wire };
}

export async function readBytes(readable: ReadableStream<Uint8Array>, n: number): Promise<Uint8Array> {
  const reader = readable.getReader();
  const out = new Uint8Array(n);
  let have = 0;

  while (have < n) {
    const { done, value } = await reader.read();

    if (done) throw new Error(`stream ended after ${have} of ${n} bytes`);
    out.set(value.subarray(0, n - have), have);
    have += value.length;
  }

  reader.releaseLock();

  return out;
}

export function clientRead(client: TLSSocket, n: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let have = 0;

  return new Promise((resolve, reject) => {
    const onData = (chunk: Buffer) => {
      chunks.push(chunk);
      have += chunk.length;

      if (have >= n) {
        client.off("data", onData);
        resolve(Buffer.concat(chunks));
      }
    };

    client.on("data", onData);
    client.once("error", reject);
  });
}

export async function write(writable: WritableStream<Uint8Array>, chunk: Uint8Array): Promise<void> {
  const writer = writable.getWriter();
  await writer.write(chunk);
  writer.releaseLock();
}
