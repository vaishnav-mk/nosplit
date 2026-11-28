import { certificatesFromPem, privateKeyFromPem } from "./pem.ts";

export const CLOSED = 0x01;
export const SENDREC = 0x02;
export const SENDAPP = 0x08;
export const RECVAPP = 0x10;

// A type literal, not an interface, so it is comparable with WebAssembly.Exports for the cast below.
export type Hunter2Exports = {
  readonly memory: WebAssembly.Memory;
  h2_alloc(len: number): number;
  h2_new(chain: number, lens: number, count: number, key: number, keyLen: number, seed: number, seedLen: number): number;
  h2_state(): number;
  h2_error(): number;
  h2_len(): number;
  h2_sendrec_buf(): number;
  h2_sendrec_ack(n: number): void;
  h2_recvrec_buf(): number;
  h2_recvrec_ack(n: number): void;
  h2_sendapp_buf(): number;
  h2_sendapp_ack(n: number): void;
  h2_recvapp_buf(): number;
  h2_recvapp_ack(n: number): void;
  h2_flush(): void;
  h2_close(): void;
  h2_server_name(): number;
};

export interface EngineOptions {
  readonly module: WebAssembly.Module;
  readonly certificateChain: string;
  readonly privateKey: string;
}

const required = [
  "memory", "h2_alloc", "h2_new", "h2_state", "h2_error", "h2_len", "h2_sendrec_buf", "h2_sendrec_ack",
  "h2_recvrec_buf", "h2_recvrec_ack", "h2_sendapp_buf", "h2_sendapp_ack", "h2_recvapp_buf", "h2_recvapp_ack",
  "h2_flush", "h2_close", "h2_server_name",
];

const newErrors = ["", "bad arguments", "private key not decodable (want RSA or EC P-256/P-384/P-521)", "engine reset failed"];

// One instance per connection: connections share nothing, and close() can wipe all of linear memory.
export class Engine {
  readonly wasm: Hunter2Exports;

  constructor(options: EngineOptions) {
    const instance = new WebAssembly.Instance(options.module);

    if (!required.every((name) => name in instance.exports)) throw new Error("hunter2: module is not hunter2.wasm");
    // SAFETY: the export names are checked above and their signatures are fixed by c/hunter2.c.
    this.wasm = instance.exports as Hunter2Exports;

    const chain = certificatesFromPem(options.certificateChain);
    const key = privateKeyFromPem(options.privateKey);
    const seed = crypto.getRandomValues(new Uint8Array(48));
    const chainLen = chain.reduce((sum, der) => sum + der.length, 0);
    let keyPtr = 0;
    let seedPtr = 0;
    let rc = -1;

    try {
      const chainPtr = this.wasm.h2_alloc(chainLen);
      const lensPtr = this.wasm.h2_alloc(4 * chain.length);
      keyPtr = this.wasm.h2_alloc(key.length);
      seedPtr = this.wasm.h2_alloc(seed.length);

      if (chainPtr === 0 || lensPtr === 0 || keyPtr === 0 || seedPtr === 0) throw new Error("hunter2: out of memory");

      const heap = this.#heap();
      const lens = new DataView(heap.buffer, lensPtr, 4 * chain.length);
      let offset = chainPtr;

      for (const [i, der] of chain.entries()) {
        heap.set(der, offset);
        lens.setUint32(4 * i, der.length, true);
        offset += der.length;
      }

      heap.set(key, keyPtr);
      heap.set(seed, seedPtr);
      rc = this.wasm.h2_new(chainPtr, lensPtr, chain.length, keyPtr, key.length, seedPtr, seed.length);
    } finally {
      // BearSSL keeps its own decoded copy of the key; the input copies go now, everything else on wipe().
      if (rc === 0) this.#heap().fill(0, keyPtr, keyPtr + key.length).fill(0, seedPtr, seedPtr + seed.length);
      else this.wipe();
      key.fill(0);
      seed.fill(0);
    }

    if (rc !== 0) throw new Error(`hunter2: ${newErrors[rc] ?? `h2_new failed (${rc})`}`);
  }

  serverName(): string {
    const heap = this.#heap();
    const ptr = this.wasm.h2_server_name();

    return new TextDecoder().decode(heap.subarray(ptr, heap.indexOf(0, ptr)));
  }

  takeRecords(): Uint8Array | undefined {
    const ptr = this.wasm.h2_sendrec_buf();

    if (ptr === 0) return undefined;
    const out = this.#heap().slice(ptr, ptr + this.wasm.h2_len());
    this.wasm.h2_sendrec_ack(out.length);

    return out;
  }

  takeApp(): Uint8Array | undefined {
    const ptr = this.wasm.h2_recvapp_buf();

    if (ptr === 0) return undefined;
    const out = this.#heap().slice(ptr, ptr + this.wasm.h2_len());
    this.wasm.h2_recvapp_ack(out.length);

    return out;
  }

  // Returns how many bytes the engine accepted; 0 means it can't take records right now.
  pushRecords(bytes: Uint8Array): number {
    const ptr = this.wasm.h2_recvrec_buf();

    if (ptr === 0) return 0;
    const n = Math.min(this.wasm.h2_len(), bytes.length);
    this.#heap().set(bytes.subarray(0, n), ptr);
    this.wasm.h2_recvrec_ack(n);

    return n;
  }

  pushApp(bytes: Uint8Array): number {
    const ptr = this.wasm.h2_sendapp_buf();

    if (ptr === 0) return 0;
    const n = Math.min(this.wasm.h2_len(), bytes.length);
    this.#heap().set(bytes.subarray(0, n), ptr);
    this.wasm.h2_sendapp_ack(n);

    return n;
  }

  // Zeroes the private key, session keys and buffered plaintext. The engine is unusable afterwards.
  wipe(): void {
    this.#heap().fill(0);
  }

  #heap(): Uint8Array {
    return new Uint8Array(this.wasm.memory.buffer);
  }
}
