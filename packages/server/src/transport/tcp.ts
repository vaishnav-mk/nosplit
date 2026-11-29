import { within } from "../shared/net/within.ts";
import { encodeLine, Framer, SENDQ_BYTES } from "./lines.ts";
import type { ByteSocket } from "./tls.ts";
import { TransportKind, type Peer, type Transport } from "./types.ts";

const FLUSH_TIMEOUT_MS = 2000;

// remoteAddress is "203.0.113.5:4242" or "[2001:db8::1]:4242".
export function parsePeer(address: string | undefined): Peer {
  const match = /^\[?(.+?)\]?:(\d+)$/.exec(address ?? "");

  return { ip: match?.[1] ?? address ?? "", port: Number(match?.[2] ?? 0) };
}

export class TcpTransport implements Transport {
  readonly kind = TransportKind.Tcp;
  readonly secure: boolean;
  readonly closed: Promise<void>;
  closeReason: string | null = null;
  readonly #socket: ByteSocket;
  readonly #writer: WritableStreamDefaultWriter<Uint8Array>;
  #queued = 0;
  #closing = false;
  #resolveClosed: () => void = () => undefined;

  constructor(
    socket: ByteSocket,
    readonly peer: Peer,
  ) {
    this.#socket = socket;
    this.secure = socket.secure;
    this.#writer = socket.writable.getWriter();
    this.closed = new Promise((resolve) => {
      this.#resolveClosed = resolve;
    });
  }

  async *lines(): AsyncIterable<string> {
    const reader: ReadableStreamDefaultReader<Uint8Array> = this.#socket.readable.getReader();
    const framer = new Framer();

    try {
      for (;;) {
        const { value, done } = await reader.read();

        if (done || this.#closing) break;

        const lines = framer.push(value);

        if (lines === null) {
          this.close("ReadQ exceeded");
          break;
        }

        yield* lines;
      }
    } catch {
      this.closeReason ??= "Connection reset by peer";
    } finally {
      // Workers drops a connect() socket as soon as the handler returns, and it returns with the session.
      // Hold the session until the close has put out ERROR, close_notify and FIN.
      if (this.#closing) await this.closed;
    }

    this.close("Connection closed");
    await this.closed;
  }

  send(line: string): void {
    if (this.#closing) return;

    const bytes = encodeLine(line);

    this.#queued += bytes.length;

    if (this.#queued > SENDQ_BYTES) {
      this.close("Max SendQ exceeded");

      return;
    }

    this.#writer.write(bytes).then(
      () => {
        this.#queued -= bytes.length;
      },
      () => this.close("Write error"),
    );
  }

  close(reason = "Closing"): void {
    if (this.#closing) return;

    this.#closing = true;
    this.closeReason ??= reason;

    // Flush what is queued (the ERROR line) unless the queue is what we are closing over. Over TLS this also sends close_notify.
    const flushed = this.#queued > SENDQ_BYTES ? Promise.resolve() : within(this.#writer.close().catch(() => undefined), FLUSH_TIMEOUT_MS, undefined);

    flushed
      .then(() => this.#socket.close())
      .catch(() => undefined)
      .finally(this.#resolveClosed);
  }
}
