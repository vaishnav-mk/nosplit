import { defined, format, message, parse, type Message, type Tags } from "@nosplit/protocol";

import { log } from "../../shared/log.ts";
import type { Transport } from "../../transport/types.ts";
import { Cap } from "../registration/caps.ts";
import { batched, withTag } from "./batch.ts";
import type { ClientView } from "./renderers.ts";

// A line whose command is neither letters nor three digits (NONEXISTENT_COMMAND) still gets its 421, labeled, like Ergo.
export function oddCommand(line: string): Message | null {
  const match = /^(@\S+ +)?(:\S+ +)?([^\s:@]\S*)/.exec(line);

  if (match === null) return null;

  const parsed = parse(`${match[1] ?? ""}${match[2] ?? ""}X${line.slice(match[0].length)}`);

  return parsed === null ? null : { ...parsed, command: defined(match[3], "the command group is not optional").toUpperCase() };
}

interface Labeled {
  readonly label: string;
  readonly lines: Message[];
}

// https://ircv3.net/specs/extensions/labeled-response. Holds the replies to a labeled command until it
// finishes: none gets an ACK, one carries the label, more go in a labeled-response batch.
export class Outbox {
  readonly #transport: Transport;
  readonly #sid: string;
  #labeled: Labeled | null = null;

  constructor(transport: Transport, sid: string) {
    this.#transport = transport;
    this.#sid = sid;
  }

  begin(view: ClientView, tags: Tags): void {
    const label = tags.get("label") ?? "";

    this.#labeled = label !== "" && view.caps.has(Cap.LabeledResponse) ? { label, lines: [] } : null;
  }

  // response: caused by the command in flight. Other clients' events and keepalives go out at once.
  send(line: Message, response: boolean): void {
    if (response && this.#labeled !== null) this.#labeled.lines.push(line);
    else this.#write(line);
  }

  end(view: ClientView): void {
    const labeled = this.#labeled;

    if (labeled === null) return;

    this.#labeled = null;

    const { label, lines } = labeled;
    // A reply that is one whole batch already (CHATHISTORY) takes the label on its BATCH line, like Ergo.
    const [start, end] = [lines[0], lines.at(-1)];
    const whole = start?.command === "BATCH" && end?.command === "BATCH" && end.params[0] === `-${start.params[0]?.slice(1)}`;
    const out = lines.length > 1 && !whole ? batched(view, "labeled-response", [], lines) : lines;
    const [first = message("ACK", [], view.server), ...rest] = out;

    this.#write(withTag(first, "label", label));

    for (const line of rest) this.#write(line);
  }

  #write(line: Message): void {
    try {
      this.#transport.send(format(line));
    } catch (error) {
      log("format_failed", { sid: this.#sid, command: line.command, error: String(error) });
    }
  }
}
