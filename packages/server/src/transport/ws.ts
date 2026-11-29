import { closeQuietly } from "../shared/close.ts";
import { byteLength, frameLines, Inbox, READQ_BYTES, SENDQ_BYTES } from "./lines.ts";
import type { Peer, Transport } from "./types.ts";

// https://ircv3.net/specs/extensions/websocket
export const BINARY = "binary.ircv3.net";
export const TEXT = "text.ircv3.net";

const SUPPORTED: ReadonlySet<string> = new Set([BINARY, TEXT]);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Close reasons are limited to 123 bytes by RFC 6455.
const MAX_CLOSE_REASON = 120;

// The first protocol the client offers that we speak; null means none was offered or none matched.
export function pickSubprotocol(header: string | null): string | null {
  const offered = (header ?? "").split(",").map((value) => value.trim());

  return offered.find((value) => SUPPORTED.has(value)) ?? null;
}

export class WsTransport implements Transport {
  readonly kind = "ws";
  readonly secure: boolean;
  readonly closed: Promise<void>;
  closeReason: string | null = null;
  readonly #ws: WebSocket;
  readonly #binary: boolean;
  readonly #inbox = new Inbox<string>();
  #closing = false;
  #resolveClosed: () => void = () => undefined;

  constructor(
    ws: WebSocket,
    readonly peer: Peer,
    subprotocol: string | null,
    secure: boolean,
  ) {
    this.#ws = ws;
    this.secure = secure;
    this.#binary = subprotocol === BINARY;
    this.closed = new Promise((resolve) => {
      this.#resolveClosed = resolve;
    });
    // Binary frames arrive as Blob by default, which the handler below can't read; the throw killed the socket.
    ws.binaryType = "arraybuffer";
    ws.accept();
    ws.addEventListener("message", (event) => {
      const text = event.data instanceof ArrayBuffer ? decoder.decode(event.data) : event.data;

      if (byteLength(text) > READQ_BYTES) {
        this.close("ReadQ exceeded");

        return;
      }

      for (const line of frameLines(text)) this.#inbox.push(line);
    });
    ws.addEventListener("close", (event) => {
      closeQuietly(ws, event.code);
      this.#finish("Connection closed");
    });
    ws.addEventListener("error", () => this.#finish("Connection reset by peer"));
  }

  lines(): AsyncIterable<string> {
    return this.#inbox;
  }

  send(line: string): void {
    if (this.#closing) return;

    if (this.#ws.bufferedAmount > SENDQ_BYTES) {
      this.close("Max SendQ exceeded");

      return;
    }

    this.#ws.send(this.#binary ? encoder.encode(line) : line);
  }

  close(reason = "Closing"): void {
    if (this.#closing) return;

    closeQuietly(this.#ws, 1000, reason.slice(0, MAX_CLOSE_REASON));
    this.#finish(reason);
  }

  #finish(reason: string): void {
    this.closeReason ??= reason;

    if (this.#closing) return;

    this.#closing = true;
    this.#inbox.end();
    this.#resolveClosed();
  }
}
