import type { EventBase, EventKind, User } from "./events.ts";
import type { OpKind } from "./ops.ts";

// SETNAME, MONITOR and CHATHISTORY: events, ops and relay requests.

// https://ircv3.net/specs/extensions/setname. `from` carries the new realname. Id "setname:<sid>:<n>", shared by every channel.
export interface SetnameEvent extends EventBase {
  readonly kind: typeof EventKind.Setname;
}

// A monitored nick came online (finished registration under it) or went offline. Sent by the nick's Nick object.
export interface MonitorEvent extends EventBase {
  readonly kind: typeof EventKind.Monitor;
  readonly online: boolean;
}

export interface SetnameOp {
  readonly kind: typeof OpKind.Setname;
  readonly id: string;
  readonly user: User;
}

export interface SetnameRequest {
  readonly id: string;
  // The session's user with its new realname.
  readonly user: User;
}

// Nicks to start and stop watching. Adding an already watched nick is harmless, so MONITOR S re-adds.
export interface MonitorRequest {
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

export interface MonitorReply {
  // The added nicks that are online now.
  readonly online: readonly User[];
}

// A CHATHISTORY reference: a msgid, or a time in ms. The bound itself is never included.
export type HistoryBound = { readonly msgid: string } | { readonly at: number };

// https://ircv3.net/specs/extensions/chathistory subcommands, as the channel answers them.
export const HistoryKind = { Latest: "latest", Before: "before", After: "after", Around: "around", Between: "between" } as const;

export type HistoryKind = (typeof HistoryKind)[keyof typeof HistoryKind];

export type HistoryQuery =
  | { readonly kind: typeof HistoryKind.Latest; readonly after: HistoryBound | null; readonly limit: number }
  | { readonly kind: typeof HistoryKind.Before; readonly bound: HistoryBound; readonly limit: number }
  | { readonly kind: typeof HistoryKind.After; readonly bound: HistoryBound; readonly limit: number }
  | { readonly kind: typeof HistoryKind.Around; readonly bound: HistoryBound; readonly limit: number }
  | { readonly kind: typeof HistoryKind.Between; readonly from: HistoryBound; readonly to: HistoryBound; readonly limit: number };

// Answered with the messages as OpAccepted.replay, oldest first.
export interface HistoryOp {
  readonly kind: typeof OpKind.History;
  readonly query: HistoryQuery;
}
