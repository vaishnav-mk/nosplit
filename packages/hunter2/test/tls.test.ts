import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import type { KeyObject } from "node:crypto";
import { once } from "node:events";
import { connect } from "node:tls";

import { describe, expect, it } from "vitest";

import { acceptTls, looksLikeTls, TlsError } from "../src/index.ts";
import { certs, clientRead, connectPair, keys, rawPair, readBytes, wasm, write } from "./helpers.ts";

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

describe("looksLikeTls", () => {
  it("recognises a real ClientHello and rejects IRC", async () => {
    const raw = rawPair();
    const client = connect({ socket: raw.client, servername: "irc.test" });
    client.on("error", () => undefined);
    const reader = raw.server.readable.getReader();
    const { value } = await reader.read();
    client.destroy();

    expect(looksLikeTls(value ?? new Uint8Array())).toBe(true);
    expect(looksLikeTls(new TextEncoder().encode("CAP LS 302\r\n"))).toBe(false);
    expect(looksLikeTls(new TextEncoder().encode("NICK x\r\n"))).toBe(false);
    expect(looksLikeTls(new Uint8Array([0x16, 0x03]))).toBe(false);
  });
});

describe("acceptTls", () => {
  for (const key of ["p256", "rsa2048"] as const) {
    it(`handshakes with ${key}, reports SNI and echoes both ways`, async () => {
      const { client, server } = connectPair({ key });
      await Promise.all([server.handshake, once(client, "secureConnect")]);

      expect(client.authorized).toBe(true);
      expect(client.getProtocol()).toBe("TLSv1.2");
      expect(client.getCipher().name).toBe(key === "p256" ? "ECDHE-ECDSA-CHACHA20-POLY1305" : "ECDHE-RSA-CHACHA20-POLY1305");
      expect(server.serverName).toBe("irc.test");

      client.write("NICK alice\r\n");
      expect(new TextDecoder().decode(await readBytes(server.readable, 12))).toBe("NICK alice\r\n");
      const reply = clientRead(client, 21);
      await write(server.writable, new TextEncoder().encode(":irc.test 001 alice\r\n"));
      expect((await reply).toString()).toBe(":irc.test 001 alice\r\n");
      await server.close();
    });
  }

  it("accepts the sniffed ClientHello as initialBytes", async () => {
    const raw = rawPair();
    const reader = raw.server.readable.getReader();
    const client = connect({ socket: raw.client, servername: "sniffed.test", ca: certs.p256, checkServerIdentity: () => undefined });
    const { value } = await reader.read();
    reader.releaseLock();
    const initialBytes = value ?? new Uint8Array();

    expect(looksLikeTls(initialBytes)).toBe(true);
    const server = acceptTls(raw.server, { module: wasm, certificateChain: certs.p256, privateKey: keys.p256, initialBytes });
    await Promise.all([server.handshake, once(client, "secureConnect")]);
    expect(server.serverName).toBe("sniffed.test");
    await server.close();
  });

  it("moves 1 MB each way intact", async () => {
    const { client, server } = connectPair({ key: "p256" });
    await server.handshake;
    const up = randomBytes(1 << 20);
    const down = randomBytes(1 << 20);
    const received = readBytes(server.readable, up.length);
    const delivered = clientRead(client, down.length);
    client.write(up);
    await write(server.writable, down);

    expect(sha(await received)).toBe(sha(up));
    expect(sha(await delivered)).toBe(sha(down));
    await server.close();
  });

  it("keeps order across many small writes", async () => {
    const { client, server } = connectPair({ key: "rsa2048" });
    await server.handshake;
    const lines = Array.from({ length: 2000 }, (_, i) => `PRIVMSG #nosplit :line ${i}\r\n`);
    const text = lines.join("");
    const delivered = clientRead(client, text.length);
    const received = readBytes(server.readable, text.length);
    const writer = server.writable.getWriter();

    for (const line of lines) {
      void writer.write(new TextEncoder().encode(line));
      client.write(line);
    }

    await writer.ready;

    expect((await delivered).toString()).toBe(text);
    expect(new TextDecoder().decode(await received)).toBe(text);
    await server.close();
  });

  it("answers a client close_notify and ends the plaintext stream cleanly", async () => {
    const { client, server, wire } = connectPair({ key: "p256", client: { ciphers: "ECDHE-ECDSA-AES128-GCM-SHA256" } });
    await Promise.all([server.handshake, once(client, "secureConnect")]);
    client.end();
    const reader = server.readable.getReader();

    expect(await reader.read()).toEqual({ done: true, value: undefined });
    await once(client, "close");
    // The last record we sent is an alert (21) of 2 + 8 nonce + 16 tag bytes: our close_notify.
    expect(Array.from(wire.at(-1)?.subarray(0, 5) ?? [])).toEqual([21, 3, 3, 0, 26]);
  });

  it("sends close_notify on close()", async () => {
    const { client, server, wire } = connectPair({ key: "p256" });
    await Promise.all([server.handshake, once(client, "secureConnect")]);
    const ended = once(client, "end");
    await server.close();
    await ended;

    // ChaCha20-Poly1305: 2 alert bytes + 16 tag bytes.
    expect(Array.from(wire.at(-1)?.subarray(0, 5) ?? [])).toEqual([21, 3, 3, 0, 18]);
    expect(server.serverName).toBe("irc.test");
  });

  for (const [name, garbage] of [["a TLS header", Buffer.from("\x16\x03\x01\x00\x05garbagegarbage")], ["random bytes", randomBytes(4096)]] as const) {
    it(`rejects a client that sends garbage after ${name}`, async () => {
      const raw = rawPair();
      const server = acceptTls(raw.server, { module: wasm, certificateChain: certs.p256, privateKey: keys.p256 });
      raw.client.write(garbage);

      await expect(server.handshake).rejects.toBeInstanceOf(TlsError);
      await expect(server.readable.getReader().read()).rejects.toBeInstanceOf(TlsError);
    });
  }

  it("rejects a client offering only unsupported suites with handshake_failure", async () => {
    const { client, server } = connectPair({ key: "p256", client: { maxVersion: "TLSv1.2", ciphers: "AES128-GCM-SHA256:ECDHE-ECDSA-AES128-SHA" } });
    const clientError = once(client, "error");

    await expect(server.handshake).rejects.toMatchObject({ name: "TlsError", code: 512 + 40 });
    expect(String((await clientError)[0])).toContain("alert handshake failure");
  });

  it("rejects a TLS 1.3-only client", async () => {
    const { client, server } = connectPair({ key: "rsa2048", client: { minVersion: "TLSv1.3" } });
    const clientError = once(client, "error");

    await expect(server.handshake).rejects.toBeInstanceOf(TlsError);
    expect(String((await clientError)[0])).toMatch(/alert/);
  });

  it("refuses keys BearSSL can't sign with", () => {
    const pem = (key: KeyObject) => key.export({ type: "pkcs8", format: "pem" }).toString();
    const k256 = pem(generateKeyPairSync("ec", { namedCurve: "secp256k1" }).privateKey);
    const ed25519 = pem(generateKeyPairSync("ed25519").privateKey);
    const accept = (privateKey: string) => () => acceptTls(rawPair().server, { module: wasm, certificateChain: certs.p256, privateKey });

    expect(accept(k256)).toThrow(/not decodable/);
    expect(accept(ed25519)).toThrow(/not decodable/);
    expect(accept("no key here")).toThrow(/PRIVATE KEY/);
  });
});
