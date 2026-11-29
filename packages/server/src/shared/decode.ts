import * as v from "valibot";

import { log, type LogFields } from "./log.ts";

// What a value that fails its schema logs: a frame from a peer, or a row this object stored (maybe on older code).
export const Invalid = { Frame: "invalid_frame", Row: "invalid_row" } as const;

export type Invalid = (typeof Invalid)[keyof typeof Invalid];

// An issue message can quote the offending field; the log keeps this much of the summary, never the payload.
const SUMMARY_CHARS = 500;

export function summary(issues: [v.GenericIssue, ...v.GenericIssue[]]): string {
  return v.summarize(issues).slice(0, SUMMARY_CHARS);
}

// Checks a value from a peer or from storage in place. Readers keep the value itself, not valibot's copy, so what
// they forward or write back keeps the fields a newer peer added. A failure logs valibot's issue summary.
export function valid<S extends v.GenericSchema>(schema: S, value: unknown, event: Invalid, fields: LogFields): value is v.InferInput<S> {
  const result = v.safeParse(schema, value);

  if (!result.success) log(event, { ...fields, issues: summary(result.issues) });

  return result.success;
}

const decoder = new TextDecoder();

// JSON from a peer (a WebSocket message) or a stored row, checked with `valid`. Null when it isn't JSON or fails.
export function decodeJson<S extends v.GenericSchema>(schema: S, data: string | ArrayBuffer, event: Invalid, fields: LogFields): v.InferInput<S> | null {
  try {
    const value: unknown = JSON.parse(data instanceof ArrayBuffer ? decoder.decode(data) : data);

    return valid(schema, value, event, fields) ? value : null;
  } catch (error) {
    log(event, { ...fields, issues: String(error).slice(0, SUMMARY_CHARS) });

    return null;
  }
}
