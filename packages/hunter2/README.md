# @nosplit/hunter2

TLS termination for Workers sockets: BearSSL 0.6 compiled to a 58 KB WebAssembly module with no imports. It turns a
raw `{ readable, writable }` byte stream, such as a Workers `Socket`, into a plaintext one. Spectrum doesn't terminate
TLS for Worker origins and gives one port, so nosplit sniffs each connection's first bytes and sends ClientHellos here.

```ts
import { acceptTls, looksLikeTls } from "@nosplit/hunter2";
import hunter2 from "@nosplit/hunter2/wasm/hunter2.wasm";

if (looksLikeTls(firstChunk)) {
  const tls = acceptTls(socket, { module: hunter2, certificateChain, privateKey, initialBytes: firstChunk });

  await tls.handshake; // race it against a timer; there's no built-in timeout
  // tls.readable and tls.writable carry plaintext; tls.serverName is the SNI; tls.close() sends close_notify
}
```

The certificate chain and key are PEM (PKCS#8, EC or RSA, unencrypted). A failed handshake rejects with a `TlsError`
whose `code` is BearSSL's. `packages/server/src/transport/tls.ts` is the full integration.

`wasm/hunter2.wasm` contains BearSSL 0.6, MIT licensed by Thomas Pornin: see `LICENSE.bearssl`.

## Limits

- TLS 1.2 only: ECDHE-ECDSA and ECDHE-RSA with ChaCha20-Poly1305 (preferred, 2.5 times faster than constant-time AES
  in wasm) and AES-GCM. No client certificates, renegotiation or session resumption.
- One wasm instance per connection, 128 KiB of memory, zeroed on close. Key copies are zeroed after setup.
- BearSSL's constant-time code paths only, but WebAssembly makes no timing promises.
- A handshake costs about 7 ms of Worker CPU with an ECDSA P-256 certificate and 17 ms with RSA-2048.

## Build

`WASI_SDK=<wasi-sdk 34> ./build.sh` downloads BearSSL, checks its SHA-256, builds with `-Oz` and `wasm-opt`, and fails
if the module has any import. The output is reproducible and checked in, so deploys need no toolchain.
