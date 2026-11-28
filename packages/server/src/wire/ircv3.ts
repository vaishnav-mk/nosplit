import type { EventBase, User } from "./events.ts";

// SETNAME, MONITOR and CHATHISTORY: events, ops and relay requests.

// https://ircv3.net/specs/extensions/setname. `from` carries the new realname. Id "setname:<sid>:<n>", shared by every channel.
export interface SetnameEvent extends EventBase {
  readonly kind: "setname";
}

// A monitored nick came online (finished registration under it) or went offline. Sent by the nick's Nick object.
export interface MonitorEvent extends EventBase {
  readonly kind: "monitor";
  readonly online: boolean;
}

export interface SetnameOp {
  readonly kind: "setname";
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
export type HistoryQuery =
  | { readonly kind: "latest"; readonly after: HistoryBound | null; readonly limit: number }
  | { readonly kind: "before"; readonly bound: HistoryBound; readonly limit: number }
  | { readonly kind: "after"; readonly bound: HistoryBound; readonly limit: number }
  | { readonly kind: "around"; readonly bound: HistoryBound; readonly limit: number }
  | { readonly kind: "between"; readonly from: HistoryBound; readonly to: HistoryBound; readonly limit: number };

// Answered with the messages as OpAccepted.replay, oldest first.
export interface HistoryOp {
  readonly kind: "history";
  readonly query: HistoryQuery;
}
