import { once } from "node:events";
import { duplexPair } from "node:stream";
import { connect, TLSSocket } from "node:tls";

import { expect, it } from "vitest";

import { Engine } from "../src/engine.ts";
import { certs, connectPair, keys, wasm } from "./helpers.ts";

import type { KeyKind } from "./helpers.ts";

const rounds = 20;

interface Case {
  readonly key: KeyKind;
  readonly cipher: string;
  readonly curve: string;
  readonly negotiated: string;
}

// An ECDSA P-256 certificate needs P-256 in the client's supported groups even when X25519 does the key exchange.
const curves = [
  { curve: "X25519:P-256", negotiated: "X25519" },
  { curve: "P-256", negotiated: "prime256v1" },
];

const cases: Case[] = curves.flatMap((group) => [
  { key: "p256" as const, cipher: "ECDHE-ECDSA-AES128-GCM-SHA256", ...group },
  { key: "p256" as const, cipher: "ECDHE-ECDSA-AES256-GCM-SHA384", ...group },
  { key: "p256" as const, cipher: "ECDHE-ECDSA-CHACHA20-POLY1305", ...group },
  { key: "rsa2048" as const, cipher: "ECDHE-RSA-AES128-GCM-SHA256", ...group },
  { key: "rsa2048" as const, cipher: "ECDHE-RSA-AES256-GCM-SHA384", ...group },
  { key: "rsa2048" as const, cipher: "ECDHE-RSA-CHACHA20-POLY1305", ...group },
]);

async function hunter2Handshake(c: Case): Promise<number> {
  const start = performance.now();
  const { client, server } = connectPair({ key: c.key, client: { ciphers: c.cipher, ecdhCurve: c.curve } });
  await Promise.all([server.handshake, once(client, "secureConnect")]);
  const elapsed = performance.now() - start;
  expect(client.getCipher().name).toBe(c.cipher);
  expect(client.getEphemeralKeyInfo()).toMatchObject({ name: c.negotiated });
  await server.close();

  return elapsed;
}

// Same client and in-memory wiring, but Node's own OpenSSL as the server: the baseline.
async function opensslHandshake(c: Case): Promise<number> {
  const start = performance.now();
  const [clientEnd, serverEnd] = duplexPair();
  const server = new TLSSocket(serverEnd, { isServer: true, cert: certs[c.key], key: keys[c.key] });
  const client = connect({ socket: clientEnd, servername: "irc.test", ca: certs[c.key], ciphers: c.cipher, ecdhCurve: c.curve });
  await Promise.all([once(server, "secure"), once(client, "secureConnect")]);
  const elapsed = performance.now() - start;
  server.destroy();
  client.destroy();

  return elapsed;
}

const median = (xs: number[]) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

it("measures handshake time per suite", { timeout: 60_000 }, async () => {
  const rows = [];

  for (const c of cases) {
    const ours: number[] = [];
    const openssl: number[] = [];

    for (let i = 0; i < rounds; i++) {
      ours.push(await hunter2Handshake(c));
      openssl.push(await opensslHandshake(c));
    }

    rows.push({ key: c.key, ecdhe: c.negotiated, cipher: c.cipher, hunter2_ms: median(ours).toFixed(2), openssl_ms: median(openssl).toFixed(2) });
  }

  console.table(rows);

  const memory = new Engine({ module: wasm, certificateChain: certs.rsa2048, privateKey: keys.rsa2048 }).wasm.memory.buffer.byteLength;
  console.log(`linear memory per connection: ${memory / 1024} KiB`);
  expect(memory).toBeLessThanOrEqual(192 * 1024);
});
