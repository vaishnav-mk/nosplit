import type { Casemapping, ModeSpec } from "@nosplit/protocol";

export type WindowKind = "status" | "channel" | "query";

/** irssi's data levels: 0 nothing new, 1 events, 2 messages, 3 highlights. */
export type Activity = 0 | 1 | 2 | 3;

/** Chathistory paging for a window: idle, a request in flight, or nothing older left. */
export type HistoryStatus = "idle" | "loading" | "done";

export type Status = "connecting" | "registering" | "connected" | "reconnecting" | "closed";

export interface SpokenData {
  readonly kind: "message" | "action" | "notice";
  readonly nick: string;
  readonly prefix: string;
  readonly text: string;
  readonly self: boolean;
  readonly highlight: boolean;
  /** The server's msgid tag, "" without one; chathistory dedupes and pages by it. */
  readonly msgid: string;
}

export type LineData =
  | SpokenData
  | { readonly kind: "join"; readonly nick: string; readonly userhost: string; readonly channel: string }
  | {
      readonly kind: "part";
      readonly nick: string;
      readonly userhost: string;
      readonly channel: string;
      readonly reason: string;
    }
  | { readonly kind: "quit"; readonly nick: string; readonly userhost: string; readonly reason: string }
  | {
      readonly kind: "kick";
      readonly nick: string;
      readonly by: string;
      readonly channel: string;
      readonly reason: string;
    }
  | { readonly kind: "nick"; readonly nick: string; readonly next: string; readonly self: boolean }
  | { readonly kind: "topic"; readonly nick: string; readonly channel: string; readonly text: string }
  | { readonly kind: "mode"; readonly target: string; readonly modes: string; readonly by: string }
  | {
      readonly kind: "names";
      readonly channel: string;
      readonly names: readonly string[];
      /** "Total of N nicks [...]" after a full NAMES reply for a joined channel, else "". */
      readonly total: string;
    }
  | { readonly kind: "info" | "error"; readonly text: string };

export type Line = LineData & { readonly id: number; readonly time: number };

export interface Member {
  readonly nick: string;
  /** Membership prefixes, highest rank first, e.g. "@+". */
  readonly prefixes: string;
  readonly away: boolean;
}

export interface IrcWindow {
  /** Casefolded name; "*" for the status window. */
  readonly id: string;
  readonly name: string;
  readonly kind: WindowKind;
  readonly lines: readonly Line[];
  readonly topic: string;
  /** Channel flags without arguments, e.g. "nt". */
  readonly modes: string;
  readonly members: ReadonlyMap<string, Member>;
  readonly joined: boolean;
  /** True between the first 353 and 366 of a NAMES reply. */
  readonly syncing: boolean;
  readonly unread: number;
  readonly highlights: number;
  readonly activity: Activity;
  readonly history: HistoryStatus;
}

export interface ServerInfo {
  readonly name: string;
  readonly network: string;
  readonly chantypes: string;
  readonly casemapping: Casemapping;
  readonly modes: ModeSpec;
  /** Prefix characters in rank order, matching modes.prefixes, e.g. "@+". */
  readonly prefixChars: string;
}

export interface ClientState {
  readonly status: Status;
  readonly nick: string;
  readonly userModes: string;
  readonly away: boolean;
  readonly server: ServerInfo;
  readonly caps: ReadonlySet<string>;
  readonly windows: readonly IrcWindow[];
  readonly active: string;
  readonly seq: number;
}
