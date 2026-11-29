import type { Message } from "@nosplit/protocol";
import { match } from "ts-pattern";
import { Batches, BatchResultKind } from "./batches.ts";

/** Where a labeled reply goes, and whether its errors are ours to hide (requests the user didn't type). */
export interface Origin {
  readonly window: string;
  readonly quiet: boolean;
}

export const RouteKind = { Drop: "drop", History: "history", Failed: "failed", Line: "line" } as const;

export type RouteKind = (typeof RouteKind)[keyof typeof RouteKind];

/** What to do with one server line. */
export type Route =
  | { readonly kind: typeof RouteKind.Drop }
  | { readonly kind: typeof RouteKind.History; readonly target: string; readonly msgs: readonly Message[] }
  | { readonly kind: typeof RouteKind.Failed; readonly window: string }
  | { readonly kind: typeof RouteKind.Line; readonly window: string | undefined };

/** The part of Connection requests go through. */
export interface LineSender {
  send(line: string): boolean;
}

/**
 * Our requests and their replies: labeled-response labels (so output lands in the window that asked),
 * chathistory batches, and hiding errors for requests the client sent on its own.
 */
export class Requests {
  #batches = new Batches();
  readonly #labels = new Map<string, Origin>();
  #next = 0;
  /** Unlabeled self-JOIN MODE queries, whose 421 we drop on servers without MODE. */
  #modeQueries = 0;

  constructor(
    private readonly conn: LineSender,
    /** Whether labeled-response is enabled right now. */
    private readonly labeled: () => boolean,
  ) {}

  reset(): void {
    this.#batches = new Batches();
    this.#labels.clear();
    this.#modeQueries = 0;
  }

  /** Sends a line, labeled when the server supports it. */
  send(out: string, origin: Origin): boolean {
    if (!this.labeled()) return this.conn.send(out);
    const label = `n${++this.#next}`;
    this.#labels.set(label, origin);

    return this.conn.send(`@label=${label} ${out}`);
  }

  /** irssi asks for channel modes on join; quietly, since the user didn't. */
  queryModes(out: string, window: string): void {
    if (this.send(out, { window, quiet: true }) && !this.labeled()) this.#modeQueries++;
  }

  route(msg: Message): Route {
    return match(this.#batches.accept(msg))
      .with({ kind: BatchResultKind.Held }, (): Route => ({ kind: RouteKind.Drop }))
      .with({ kind: BatchResultKind.Closed }, (batch): Route => {
        this.#labels.delete(batch.label);

        return batch.history ? { kind: RouteKind.History, ...batch.history } : { kind: RouteKind.Drop };
      })
      .with({ kind: BatchResultKind.Line }, (batch): Route => {
        const origin = this.#labels.get(batch.label);

        if (msg.tags.has("label")) this.#labels.delete(batch.label);

        if (origin?.quiet && (msg.command === "FAIL" || /^[45]\d\d$/.test(msg.command))) return msg.params[0] === "CHATHISTORY" ? { kind: RouteKind.Failed, window: origin.window } : { kind: RouteKind.Drop };

        if (this.#modeQueries > 0 && (msg.command === "324" || (msg.command === "421" && msg.params[1] === "MODE"))) {
          this.#modeQueries--;

          if (msg.command === "421") return { kind: RouteKind.Drop };
        }

        return { kind: RouteKind.Line, window: origin?.window };
      })
      .exhaustive();
  }
}
