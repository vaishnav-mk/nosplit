import { closeQuietly } from "../shared/close.ts";
import type { RelayFrame, ReplyOf, RequestKind, RequestOf } from "../wire/frames.ts";

export type EventFrame = Extract<RelayFrame, { t: "event" }>;

// The session's connection to its relay: requests with replies, plus pushed events.
export interface Link {
  request<K extends RequestKind>(kind: K, body: RequestOf<K>): Promise<ReplyOf<K>>;
  close(): void;
}

export interface LinkEvents {
  event(frame: EventFrame): void;
  closed(): void;
}

export type Connector = (events: LinkEvents) => Promise<Link>;

interface Pending {
  resolve(body: ReplyOf<RequestKind>): void;
  reject(error: Error): void;
}

const decoder = new TextDecoder();

export class SocketLink implements Link {
  readonly #ws: WebSocket;
  readonly #pending = new Map<number, Pending>();
  #id = 0;

  constructor(ws: WebSocket, events: LinkEvents) {
    this.#ws = ws;
    ws.accept();
    ws.addEventListener("message", (message) => {
      const frame: RelayFrame = JSON.parse(message.data instanceof ArrayBuffer ? decoder.decode(message.data) : message.data);

      if (frame.t === "event") {
        events.event(frame);

        return;
      }

      const pending = this.#pending.get(frame.id);

      this.#pending.delete(frame.id);

      if (frame.t === "fail") pending?.reject(new Error(frame.error));
      else pending?.resolve(frame.body);
    });
    ws.addEventListener("close", (event) => {
      closeQuietly(ws, event.code);

      for (const pending of this.#pending.values()) pending.reject(new Error("relay link closed"));

      this.#pending.clear();
      events.closed();
    });
  }

  request<K extends RequestKind>(kind: K, body: RequestOf<K>): Promise<ReplyOf<K>> {
    this.#id += 1;

    const id = this.#id;

    return new Promise((resolve, reject) => {
      // SAFETY: the relay answers request `id` with the reply type of that request's kind.
      this.#pending.set(id, { resolve: (reply) => resolve(reply as ReplyOf<K>), reject });
      this.#ws.send(JSON.stringify({ t: "req", id, kind, body }));
    });
  }

  close(): void {
    closeQuietly(this.#ws, 1000, "session closed");
  }
}
