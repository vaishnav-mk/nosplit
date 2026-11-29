import { match } from "ts-pattern";

import { log } from "../../shared/log.ts";
import { CloseCode, closeQuietly } from "../../shared/net/close.ts";
import { REQUEST_TIMEOUT_MS } from "../../shared/net/version.ts";
import { FrameType, type RelayFrame, type ReplyOf, type RequestKind, type RequestOf } from "../../wire/frames.ts";

export type EventFrame = Extract<RelayFrame, { t: typeof FrameType.Event }>;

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

// Which session and relay a link joins, and how long the dial took, for its timing log.
export interface LinkLabel {
  readonly sid: string;
  readonly relay: string;
  readonly dial: number;
}

const decoder = new TextDecoder();

export class RequestTimeout extends Error {}

// The part of a WebSocket the link uses.
export type RelaySocket = Pick<WebSocket, "accept" | "send" | "close" | "addEventListener">;

export class SocketLink implements Link {
  readonly #ws: RelaySocket;
  readonly #pending = new Map<number, Pending>();
  // Round trip of the first request of each kind (the registration and first-join path) and the slowest, logged at close.
  readonly #firsts = new Map<string, number>();
  #id = 0;

  constructor(ws: RelaySocket, events: LinkEvents, label: LinkLabel) {
    this.#ws = ws;
    ws.accept();
    ws.addEventListener("message", (message) => {
      const frame: RelayFrame = JSON.parse(message.data instanceof ArrayBuffer ? decoder.decode(message.data) : message.data);

      if (frame.t === FrameType.Event) {
        events.event(frame);

        return;
      }

      const pending = this.#pending.get(frame.id);

      this.#pending.delete(frame.id);

      // A reply after its timeout finds nothing pending.
      match(frame)
        .with({ t: FrameType.Fail }, ({ error }) => pending?.reject(new Error(error)))
        .with({ t: FrameType.Reply }, ({ body }) => pending?.resolve(body))
        .exhaustive();
    });
    ws.addEventListener("close", (event) => {
      closeQuietly(ws, event.code);

      log("link_timings", { ...label, ...Object.fromEntries(this.#firsts) });

      for (const pending of this.#pending.values()) pending.reject(new Error("relay link closed"));

      this.#pending.clear();
      events.closed();
    });
  }

  request<K extends RequestKind>(kind: K, body: RequestOf<K>): Promise<ReplyOf<K>> {
    this.#id += 1;

    const id = this.#id;
    const started = Date.now();

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new RequestTimeout(`relay request ${kind} timed out`));
      }, REQUEST_TIMEOUT_MS);

      const answered = (reply: ReplyOf<RequestKind>): void => {
        const ms = Date.now() - started;

        clearTimeout(timer);

        if (!this.#firsts.has(kind)) this.#firsts.set(kind, ms);

        this.#firsts.set(`${kind}_max`, Math.max(ms, this.#firsts.get(`${kind}_max`) ?? 0));

        // SAFETY: the relay answers request `id` with the reply type of that request's kind.
        resolve(reply as ReplyOf<K>);
      };

      const failed = (error: Error): void => {
        clearTimeout(timer);
        reject(error);
      };

      this.#pending.set(id, { resolve: answered, reject: failed });
      this.#ws.send(JSON.stringify({ t: FrameType.Req, id, kind, body }));
    });
  }

  close(): void {
    closeQuietly(this.#ws, CloseCode.Normal, "session closed");
  }
}
