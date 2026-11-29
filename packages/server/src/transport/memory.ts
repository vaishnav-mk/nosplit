import { Inbox } from "./lines.ts";
import { TransportKind, type Peer, type Transport } from "./types.ts";

// For unit tests: feed lines with input(), read what the server sent with take().
export class MemoryTransport implements Transport {
  readonly kind = TransportKind.Ws;
  readonly peer: Peer = { ip: "192.0.2.1", port: 4242 };
  // Tests set this to stand in for a TLS or wss client.
  secure = false;
  readonly closed: Promise<void>;
  closeReason: string | null = null;
  readonly #inbox = new Inbox<string>();
  #sent: string[] = [];
  #closing = false;
  #resolveClosed: () => void = () => undefined;

  constructor() {
    this.closed = new Promise((resolve) => {
      this.#resolveClosed = resolve;
    });
  }

  input(...lines: readonly string[]): void {
    for (const line of lines) this.#inbox.push(line);
  }

  // The peer hanging up.
  end(): void {
    this.closeReason ??= "Connection closed";
    this.#inbox.end();
  }

  take(): string[] {
    return this.#sent.splice(0);
  }

  get isClosed(): boolean {
    return this.#closing;
  }

  lines(): AsyncIterable<string> {
    return this.#inbox;
  }

  send(line: string): void {
    if (!this.#closing) this.#sent.push(line);
  }

  close(reason = "Closing"): void {
    if (this.#closing) return;

    this.#closing = true;
    this.closeReason ??= reason;
    this.#inbox.end();
    this.#resolveClosed();
  }
}
