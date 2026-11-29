import * as v from "valibot";

import { EVENT_BASE, EventKind, list, OpKind, UserSchema } from "./base.ts";

// SETNAME, MONITOR and CHATHISTORY: events, ops and relay requests.

// https://ircv3.net/specs/extensions/setname. `from` carries the new realname. Id "setname:<sid>:<n>", shared by every channel.
export const SetnameEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Setname) });

export type SetnameEvent = v.InferOutput<typeof SetnameEventSchema>;

// A monitored nick came online (finished registration under it) or went offline. Sent by the nick's Nick object.
export const MonitorEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Monitor), online: v.boolean() });

export type MonitorEvent = v.InferOutput<typeof MonitorEventSchema>;

export const SetnameOpSchema = v.object({ kind: v.literal(OpKind.Setname), id: v.string(), user: UserSchema });

export type SetnameOp = v.InferOutput<typeof SetnameOpSchema>;

export const SetnameRequestSchema = v.object({
  id: v.string(),
  // The session's user with its new realname.
  user: UserSchema,
});

export type SetnameRequest = v.InferOutput<typeof SetnameRequestSchema>;

// Nicks to start and stop watching. Adding an already watched nick is harmless, so MONITOR S re-adds.
export const MonitorRequestSchema = v.object({ add: list(v.string()), remove: list(v.string()) });

export type MonitorRequest = v.InferOutput<typeof MonitorRequestSchema>;

export const MonitorReplySchema = v.object({
  // The added nicks that are online now.
  online: list(UserSchema),
});

export type MonitorReply = v.InferOutput<typeof MonitorReplySchema>;

// A CHATHISTORY reference: a msgid, or a time in ms. The bound itself is never included.
const HistoryBoundSchema = v.union([v.object({ msgid: v.string() }), v.object({ at: v.number() })]);

export type HistoryBound = v.InferOutput<typeof HistoryBoundSchema>;

// https://ircv3.net/specs/extensions/chathistory subcommands, as the channel answers them.
export const HistoryKind = { Latest: "latest", Before: "before", After: "after", Around: "around", Between: "between" } as const;

export type HistoryKind = (typeof HistoryKind)[keyof typeof HistoryKind];

const HistoryQuerySchema = v.variant("kind", [
  v.object({ kind: v.literal(HistoryKind.Latest), after: v.nullable(HistoryBoundSchema), limit: v.number() }),
  v.object({ kind: v.literal(HistoryKind.Before), bound: HistoryBoundSchema, limit: v.number() }),
  v.object({ kind: v.literal(HistoryKind.After), bound: HistoryBoundSchema, limit: v.number() }),
  v.object({ kind: v.literal(HistoryKind.Around), bound: HistoryBoundSchema, limit: v.number() }),
  v.object({ kind: v.literal(HistoryKind.Between), from: HistoryBoundSchema, to: HistoryBoundSchema, limit: v.number() }),
]);

export type HistoryQuery = v.InferOutput<typeof HistoryQuerySchema>;

// Answered with the messages as OpAccepted.replay, oldest first.
export const HistoryOpSchema = v.object({ kind: v.literal(OpKind.History), query: HistoryQuerySchema });

export type HistoryOp = v.InferOutput<typeof HistoryOpSchema>;
