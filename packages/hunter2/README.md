# @nosplit/hunter2

TLS termination for Workers sockets. BearSSL 0.6 compiled to WebAssembly, wrapped so a raw `{ readable, writable }` byte stream (a Workers `Socket`) becomes a plaintext one. Spectrum can't terminate TLS for Worker origins and gives us one port, so nosplit sniffs the first bytes of each connection: a ClientHello goes through hunter2, anything else is plain IRC.

Runs in Workers and Node. No WASI imports; the module needs an empty import object.

## API

```ts
import { acceptTls, looksLikeTls, TlsError } from "@nosplit/hunter2";
import hunter2 from "@nosplit/hunter2/wasm/hunter2.wasm"; // a WebAssembly.Module in Workers

looksLikeTls(bytes: Uint8Array): boolean
```

True when `bytes` starts with a TLS handshake record header (`16 03 0x`) carrying a ClientHello. IRC lines start with printable ASCII, so this never fires on a real IRC client.

```ts
acceptTls(stream: TlsStream, options: AcceptTlsOptions): TlsConnection

interface TlsStream { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }
interface AcceptTlsOptions {
  module: WebAssembly.Module;   // wasm/hunter2.wasm
  certificateChain: string;     // PEM, leaf first, up to 8 certificates
  privateKey: string;           // PEM: PKCS#8 "PRIVATE KEY", "EC PRIVATE KEY" or "RSA PRIVATE KEY", unencrypted
  initialBytes?: Uint8Array;    // bytes already read from stream.readable (release the reader lock first)
}
interface TlsConnection extends TlsStream {
  readonly serverName: string;  // SNI from the ClientHello, "" until the handshake completes or if none was sent
  readonly handshake: Promise<void>;
  close(): Promise<void>;       // sends close_notify, flushes, closes the writable, cancels the readable
}
```

- `acceptTls` is synchronous. Bad PEM or an unsupported key throws right away. It takes the reader and writer locks on `stream`.
- `handshake` rejects with a `TlsError` (`code` is BearSSL's error: `256 + alert` received, `512 + alert` sent). The same error errors the plaintext `readable`.
- The plaintext `readable` closes cleanly on the client's close_notify (hunter2 answers it) and also on a bare TCP EOF after the handshake. A truncated IRC line is dropped by line framing anyway. EOF during the handshake is an error.
- Closing or aborting the plaintext `writable`, or cancelling the plaintext `readable`, all mean `close()`.
- The plaintext `readable` applies backpressure: hunter2 reads the socket only while someone reads plaintext. The handshake runs without a reader.
- No handshake timeout. Race `handshake` against a timer and call `close()` (see the snippet).
- `serverName` is attacker-controlled bytes. BearSSL caps it at 255; treat it as untrusted.

## Integration (`packages/server/src/transport/tcp.ts`)

`TcpTransport` only uses `readable`, `writable` and `close()` of its socket. Widen its constructor to `ByteSocket` and route each connection through `sniff`:

```ts
import { acceptTls, looksLikeTls } from "@nosplit/hunter2";
import hunter2 from "@nosplit/hunter2/wasm/hunter2.wasm";

import type { TlsStream } from "@nosplit/hunter2";

const HANDSHAKE_TIMEOUT_MS = 10_000;

// What TcpTransport needs. A Workers Socket and a TLS connection both fit.
export interface ByteSocket extends TlsStream {
  close(): Promise<void>;
}

export interface TlsSecrets {
  readonly TLS_CERT_CHAIN: string;
  readonly TLS_KEY: string;
}

// Puts peeked bytes back in front of the rest of the stream, for the plain IRC path.
function prepend(first: Uint8Array, rest: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = rest.getReader();
  let pending: Uint8Array | undefined = first;

  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      if (pending !== undefined) {
        controller.enqueue(pending);
        pending = undefined;

        return;
      }

      const { done, value } = await reader.read();

      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: reader.cancel.bind(reader),
  });
}

// Peeks the first chunk: a ClientHello goes through hunter2, anything else is plain IRC.
// Returns null when the client left before sending anything or the handshake failed.
export async function sniff(socket: Socket, secrets: TlsSecrets): Promise<ByteSocket | null> {
  const reader = socket.readable.getReader();
  const first = await reader.read().catch(() => null);
  reader.releaseLock();

  if (first === null || first.done) {
    await socket.close().catch(() => undefined);

    return null;
  }

  const initialBytes: Uint8Array = first.value;

  if (!looksLikeTls(initialBytes)) {
    return { readable: prepend(initialBytes, socket.readable), writable: socket.writable, close: socket.close.bind(socket) };
  }

  const tls = acceptTls(socket, {
    module: hunter2,
    certificateChain: secrets.TLS_CERT_CHAIN,
    privateKey: secrets.TLS_KEY,
    initialBytes,
  });

  const timer = setTimeout(() => void tls.close(), HANDSHAKE_TIMEOUT_MS);

  try {
    await tls.handshake;
  } catch {
    await socket.close().catch(() => undefined);

    return null;
  } finally {
    clearTimeout(timer);
  }

  return {
    readable: tls.readable,
    writable: tls.writable,
    close: async () => {
      await tls.close();
      await socket.close().catch(() => undefined);
    },
  };
}
```

In the `connect(socket)` handler: `const s = await sniff(socket, env); if (s !== null) new TcpTransport(s, parsePeer(...))`. Set the secrets with `wrangler secret put TLS_CERT_CHAIN` / `TLS_KEY` (PEM). A secret holds 5 KB, which fits an ECDSA chain comfortably; an RSA-2048 chain is close.

## Limits

- TLS 1.2 only. A TLS 1.3-only client gets `protocol_version`.
- Suites: ECDHE-ECDSA and ECDHE-RSA with ChaCha20-Poly1305, AES-128-GCM and AES-256-GCM. Server order is enforced, ChaCha20 first: it runs about 2.5x faster than constant-time AES in wasm (Node: ~290-360 MB/s vs ~115-140 MB/s).
- ECDHE groups: X25519, P-256, P-384, P-521. Certificate keys: RSA (up to 4096) or EC P-256/P-384/P-521. RSA signatures are PKCS#1 v1.5 (BearSSL has no RSA-PSS in TLS).
- No client certificates, no renegotiation (a client request gets `no_renegotiation`), no session resumption (no cache, no tickets: every connection pays a full handshake). No ALPN, OCSP stapling or certificate selection by SNI: one chain per `acceptTls` call.
- One wasm instance per connection: 128 KiB of linear memory each (16.7 KB input buffer, 4.2 KB output buffer, BearSSL context, 32 KB stack). Outgoing records carry at most 4 KB of plaintext.

## Security

- BearSSL's constant-time code only: `aes_ct64`, `ghash_ctmul64`, `chacha20_ct`, `poly1305_ctmul`, `ec_all_m31`, `ecdsa_i31`, `rsa_i31`.
- WebAssembly gives no timing guarantees. BearSSL's constant-time code avoids secret-dependent branches and memory indices, and the 32x32 and 64x64 multiplies compile to native multiply instructions on current V8, but nothing in the wasm spec or the JIT promises that.
- The DRBG is seeded with 48 bytes from `crypto.getRandomValues` per connection.
- Key handling: the DER key is copied into wasm, decoded by BearSSL, and the input copy (wasm and JS) is zeroed straight after. When a connection ends for any reason, all of its linear memory is zeroed (key, session keys, buffered plaintext). The PEM string you pass in is a JS string and can't be wiped; keep it in a secret binding.
- hunter2 never logs.

## Cost per handshake

Node 26 on an Apple M-series laptop, warm, median of 20, in-memory transport. Wall time for a full handshake with Node's TLS client, next to Node's own OpenSSL server in the same harness:

| Certificate | ECDHE | hunter2 | OpenSSL |
|---|---|---|---|
| ECDSA P-256 | X25519 | 1.5-1.7 ms | 0.85-0.95 ms |
| ECDSA P-256 | P-256 | 1.8-1.9 ms | 0.85-0.95 ms |
| RSA-2048 | X25519 | 3.9 ms | 1.4 ms |
| RSA-2048 | P-256 | 4.3-4.5 ms | 1.5 ms |

The suite barely matters (the bulk cipher is a few hundred bytes of a handshake). Server-side compute alone, measured inside hunter2: 0.8 ms (ECDSA + X25519), 1.2 ms (ECDSA + P-256), 3.1 ms (RSA-2048 + X25519), plus 0.1-0.3 ms to instantiate and load the key.

In a deployed Worker (CPU time from `wrangler tail`, 200-400 iterations): instantiate and load the key costs 1.0 ms (P-256) or 1.6 ms (RSA-2048); producing the server's first flight (ServerHello through ServerHelloDone, i.e. ECDHE keygen plus the signature) costs about 5.5 ms (ECDSA P-256) or 15 ms (RSA-2048) including that. Use an ECDSA P-256 certificate.

## Building

`./build.sh` (or `npm run build -w @nosplit/hunter2`). Needs wasi-sdk (`WASI_SDK`, no default), `wasm-opt` and Node on PATH. It downloads BearSSL 0.6 into `.cache/` (gitignored), checks its SHA-256, compiles all of BearSSL with `-Oz` into a static archive, links `c/hunter2.c` against it with `--gc-sections`, runs `wasm-opt -Oz`, and fails if the result has any import. The output is byte-for-byte reproducible.

`wasm/hunter2.wasm` is checked in: 57,596 bytes, 28,837 gzipped.

Test fixtures (`test/fixtures/test-only-*`) are self-signed, test-only keys; `test/fixtures/generate.sh` recreates them.
