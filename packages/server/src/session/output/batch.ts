import { message, type Message } from "@nosplit/protocol";

import { Cap } from "../registration/caps.ts";
import type { ClientView } from "./renderers.ts";

// https://ircv3.net/specs/extensions/batch. Ids are alphanumeric, unique within the connection.
export function batchId(): string {
  return crypto.randomUUID().slice(0, 8);
}

export function withTag(line: Message, key: string, value: string): Message {
  return { ...line, tags: new Map([...line.tags, [key, value]]) };
}

// Wraps lines in BATCH +id ... BATCH -id for batch clients; others get the lines bare.
// Lines already in a batch stay in it, so an inner batch nests whole inside this one.
export function batched(view: ClientView, type: string, params: readonly string[], lines: readonly Message[]): Message[] {
  if (!view.caps.has(Cap.Batch)) return [...lines];

  const id = batchId();

  return [
    message("BATCH", [`+${id}`, type, ...params], view.server),
    ...lines.map((line) => (line.tags.has("batch") ? line : withTag(line, "batch", id))),
    message("BATCH", [`-${id}`], view.server),
  ];
}
