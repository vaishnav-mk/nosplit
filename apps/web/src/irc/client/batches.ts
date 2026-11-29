import type { Message } from "@nosplit/protocol";

interface OpenBatch {
  readonly type: string;
  readonly params: readonly string[];
  readonly label: string;
  readonly msgs: Message[];
}

export interface History {
  readonly target: string;
  readonly msgs: readonly Message[];
}

export const BatchResultKind = { Line: "line", Held: "held", Closed: "closed" } as const;

export type BatchResultKind = (typeof BatchResultKind)[keyof typeof BatchResultKind];

/** What a server line means for batch handling. */
export type BatchResult =
  | { readonly kind: typeof BatchResultKind.Line; readonly label: string }
  | { readonly kind: typeof BatchResultKind.Held }
  | { readonly kind: typeof BatchResultKind.Closed; readonly label: string; readonly history: History | null };

/**
 * IRCv3 batches: chathistory batches are buffered whole and handed back on close, everything else
 * passes through with the label of its outermost labeled-response batch, so replies find their window.
 */
export class Batches {
  readonly #open = new Map<string, OpenBatch>();

  accept(msg: Message): BatchResult {
    const ref = msg.tags.get("batch") ?? "";
    const parent = this.#open.get(ref);
    const label = msg.tags.get("label") ?? parent?.label ?? "";

    if (msg.command !== "BATCH") {
      if (parent?.type !== "chathistory") return { kind: BatchResultKind.Line, label };
      parent.msgs.push(msg);

      return { kind: BatchResultKind.Held };
    }

    const [id = "", type = "", ...params] = msg.params;

    if (id.startsWith("+")) {
      // A chathistory batch nested in another one (labeled-response) still collects into itself.
      this.#open.set(id.slice(1), { type, params, label, msgs: [] });

      return { kind: BatchResultKind.Held };
    }

    const done = this.#open.get(id.slice(1));
    this.#open.delete(id.slice(1));

    if (!done) return { kind: BatchResultKind.Held };
    const history = done.type === "chathistory" ? { target: done.params[0] ?? "", msgs: done.msgs } : null;

    return { kind: BatchResultKind.Closed, label: parent ? "" : done.label, history };
  }
}
