import { CLOSED, Engine, SENDAPP } from "./engine.ts";
import { TlsError } from "./errors.ts";

import type { AcceptTlsOptions, TlsConnection, TlsStream } from "./types.ts";

const BR_ERR_IO = 31;

class Connection implements TlsConnection {
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
  readonly handshake: Promise<void>;
  readonly #engine: Engine;
  readonly #reader: ReadableStreamDefaultReader<Uint8Array>;
  readonly #writer: WritableStreamDefaultWriter<Uint8Array>;
  readonly #handshake = Promise.withResolvers<void>();
  #controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  #initial: Uint8Array | undefined;
  #serverName = "";
  #handshook = false;
  #enqueued = false;
  #readableDone = false;
  #closed: Promise<void> | undefined;

  constructor(stream: TlsStream, options: AcceptTlsOptions) {
    this.#engine = new Engine(options);
    this.#initial = options.initialBytes;
    this.#reader = stream.readable.getReader();
    this.#writer = stream.writable.getWriter();
    this.handshake = this.#handshake.promise;
    // Failures also surface on the plaintext streams; don't make an unobserved handshake an unhandled rejection.
    this.handshake.catch(() => undefined);
    this.readable = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.#controller = controller;
      },
      pull: () => this.#pull(),
      cancel: () => {
        this.#readableDone = true;

        return this.close();
      },
    });
    this.writable = new WritableStream<Uint8Array>({
      write: (chunk) => this.#write(chunk),
      close: this.close,
      abort: this.close,
    });
  }

  get serverName(): string {
    return this.#serverName;
  }

  readonly close = (): Promise<void> => {
    if (this.#closed === undefined) {
      this.#engine.wasm.h2_close();
      this.#pump();
      this.#teardown(undefined);
    }

    return this.#closed ?? Promise.resolve();
  };

  async #pull(): Promise<void> {
    this.#enqueued = false;

    while (this.#closed === undefined && !this.#enqueued) {
      let chunk = this.#initial;
      this.#initial = undefined;

      if (chunk === undefined) {
        const result = await this.#reader.read().catch(() => undefined);

        if (result === undefined) return this.#teardown(new TlsError(BR_ERR_IO, "socket read failed"));

        if (result.done) {
          // A missing close_notify after the handshake is tolerated: IRC framing drops a truncated line anyway.
          return this.#teardown(this.#handshook ? undefined : new TlsError(BR_ERR_IO, "connection closed during handshake"));
        }

        chunk = result.value;
      }

      this.#feed(chunk);
    }
  }

  #feed(chunk: Uint8Array): void {
    let offset = 0;

    while (offset < chunk.length && this.#closed === undefined) {
      this.#pump();

      if (this.#closed !== undefined) return;
      const n = this.#engine.pushRecords(chunk.subarray(offset));

      if (n === 0) return this.#teardown(new TlsError(this.#engine.wasm.h2_error(), "engine stopped accepting records"));
      offset += n;
    }

    this.#pump();
  }

  // Moves everything the engine has ready: records to the socket, plaintext to the reader.
  #pump(): void {
    while (this.#closed === undefined) {
      const state = this.#engine.wasm.h2_state();

      if ((state & CLOSED) !== 0) {
        const code = this.#engine.wasm.h2_error();

        return this.#teardown(code === 0 && this.#handshook ? undefined : new TlsError(code, code === 0 ? "closed during handshake" : undefined));
      }

      const records = this.#engine.takeRecords();

      if (records !== undefined) {
        this.#writer.write(records).catch(() => this.#teardown(new TlsError(BR_ERR_IO, "socket write failed")));
        continue;
      }

      const app = this.#engine.takeApp();

      if (app !== undefined) {
        if (!this.#readableDone) this.#controller?.enqueue(app);
        this.#enqueued = true;
        continue;
      }

      if (!this.#handshook && (state & SENDAPP) !== 0) {
        this.#handshook = true;
        this.#serverName = this.#engine.serverName();
        this.#handshake.resolve();
      }

      return;
    }
  }

  async #write(chunk: Uint8Array): Promise<void> {
    await this.handshake;
    let offset = 0;

    while (offset < chunk.length) {
      if (this.#closed !== undefined) throw new TlsError(0, "connection closed");
      const n = this.#engine.pushApp(chunk.subarray(offset));

      if (n === 0) throw new TlsError(this.#engine.wasm.h2_error(), "engine stopped accepting application data");
      offset += n;
      this.#pump();
      await this.#writer.ready;
    }

    if (this.#closed !== undefined) throw new TlsError(0, "connection closed");
    this.#engine.wasm.h2_flush();
    this.#pump();
  }

  // The single exit: settles the handshake and plaintext streams, flushes queued records, wipes the engine.
  #teardown(error: TlsError | undefined): void {
    if (this.#closed !== undefined) return;
    this.#handshake.reject(error ?? new TlsError(0, "connection closed before the handshake completed"));

    if (!this.#readableDone) {
      this.#readableDone = true;

      if (error === undefined) this.#controller?.close();
      else this.#controller?.error(error);
    }

    this.#engine.wipe();
    // Cancel only after the last record is flushed: cancelling some sockets' readable tears down both directions.
    this.#closed = this.#writer
      .close()
      .catch(() => undefined)
      .then(() => this.#reader.cancel())
      .catch(() => undefined);
  }
}

export function acceptTls(stream: TlsStream, options: AcceptTlsOptions): TlsConnection {
  return new Connection(stream, options);
}
