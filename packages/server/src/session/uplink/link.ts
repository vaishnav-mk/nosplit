import { match } from "ts-pattern";
import * as v from "valibot";

import { decodeJson, Invalid, summary, valid } from "../../shared/decode.ts";
import { log, type LogFields } from "../../shared/log.ts";
import { CloseCode, closeQuietly } from "../../shared/net/close.ts";
import { REQUEST_TIMEOUT_MS } from "../../shared/net/version.ts";
import { FrameLabelSchema, FrameType, RelayFrameSchema, REPLIES, type RelayFrame, type ReplyOf, type RequestKind, type RequestOf } from "../../wire/frames.ts";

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

type ReplyFrame = Extract<RelayFrame, { t: typeof FrameType.Reply }>;

interface Pending {
  resolve(frame: ReplyFrame): void;
  reject(error: Error): void;
}

// Which session and relay a link joins, and how long the dial took, for its timing log.
export interface LinkLabel {
  readonly sid: string;
  readonly relay: string;
  readonly dial: number;
}


export class RequestTimeout extends Error {}

// The part of a WebSocket the link uses.
export type RelaySocket = Pick<WebSocket, "accept" | "send" | "close" | "addEventListener">;

export class SocketLink implements Link {
  readonly #ws: RelaySocket;
  readonly #pending = new Map<number, Pending>();
  // Round trip of the first request of each kind (the registration and first-join path) and the slowest, logged at close.
  readonly #firsts = new Map<string, number>();
  readonly #fields: LogFields;
  #id = 0;

  constructor(ws: RelaySocket, events: LinkEvents, label: LinkLabel) {
    this.#ws = ws;
    this.#fields = { sid: label.sid, relay: label.relay };
    ws.accept();
    ws.addEventListener("message", (message) => {
      const fields = this.#fields;
      const frame = decodeJson(FrameLabelSchema, message.data, Invalid.Frame, fields);

      // An event this code can't read (a kind from a newer relay) is dropped; a reply fails its request now.
      if (frame === null || !valid(RelayFrameSchema, frame, Invalid.Frame, fields)) {
        if (frame?.id !== undefined) this.#settle(frame.id, (pending) => pending.reject(new Error("unreadable reply from the relay")));

        return;
      }

      // A reply after its timeout finds nothing pending.
      match<RelayFrame, void>(frame)
        .with({ t: FrameType.Event }, (event) => events.event(event))
        .with({ t: FrameType.Fail }, ({ id, error }) => this.#settle(id, (pending) => pending.reject(new Error(error))))
        .with({ t: FrameType.Reply }, (reply) => this.#settle(reply.id, (pending) => pending.resolve(reply)))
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

      const answered = ({ body }: ReplyFrame): void => {
        const ms = Date.now() - started;
        // The session only reads replies, so valibot's copy is enough here.
        const reply = v.safeParse(REPLIES[kind], body);

        clearTimeout(timer);

        if (!this.#firsts.has(kind)) this.#firsts.set(kind, ms);

        this.#firsts.set(`${kind}_max`, Math.max(ms, this.#firsts.get(`${kind}_max`) ?? 0));

        if (reply.success) return resolve(reply.output);

        log(Invalid.Frame, { ...this.#fields, kind, issues: summary(reply.issues) });
        reject(new Error(`unreadable ${kind} reply from the relay`));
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

  #settle(id: number, settle: (pending: Pending) => void): void {
    const pending = this.#pending.get(id);

    this.#pending.delete(id);

    if (pending !== undefined) settle(pending);
  }
}
