import type { EngineOptions } from "./engine.ts";

export interface TlsStream {
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
}

export interface AcceptTlsOptions extends EngineOptions {
  // Bytes already read from `stream.readable` (the sniffed ClientHello). Release the reader lock first.
  readonly initialBytes?: Uint8Array;
}

export interface TlsConnection extends TlsStream {
  // SNI host name the client asked for, or "" (before the handshake, or when the client sent none).
  readonly serverName: string;
  readonly handshake: Promise<void>;
  close(): Promise<void>;
}
