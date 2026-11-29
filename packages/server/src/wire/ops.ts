import type { ChannelView, ChatCommand, Sequenced, TagPairs, User } from "./events.ts";
import type { HistoryOp, SetnameOp } from "./ircv3.ts";
import type { InviteOp, KickOp, ModeOp, OpNumeric } from "./modes.ts";

// Ops a session asks a channel to apply. The relay adds the sender's sid; the channel knows the relay from the link.

export const OpKind = {
  Join: "join",
  Part: "part",
  Message: "message",
  Topic: "topic",
  Nick: "nick",
  Quit: "quit",
  Attach: "attach",
  Away: "away",
  Account: "account",
  Mode: "mode",
  Kick: "kick",
  Invite: "invite",
  Setname: "setname",
  History: "history",
} as const;

export type OpKind = (typeof OpKind)[keyof typeof OpKind];

export interface JoinOp {
  readonly kind: typeof OpKind.Join;
  // The name as the joiner typed it; the first joiner's spelling becomes the channel's display name.
  readonly name: string;
  readonly user: User;
  readonly key: string | null;
}

export interface PartOp {
  readonly kind: typeof OpKind.Part;
  readonly reason: string | null;
}

export interface MessageOp {
  readonly kind: typeof OpKind.Message;
  // Carried because a -n channel takes messages from non-members.
  readonly from: User;
  readonly command: ChatCommand;
  readonly text: string;
  readonly tags: TagPairs;
  // STATUSMSG: the prefixes before the channel name ("@" in PRIVMSG @#chan).
  readonly status?: string | undefined;
}

export interface TopicOp {
  readonly kind: typeof OpKind.Topic;
  readonly topic: string;
}

export interface NickOp {
  readonly kind: typeof OpKind.Nick;
  readonly id: string;
  readonly user: User;
}

export interface QuitOp {
  readonly kind: typeof OpKind.Quit;
  readonly id: string;
  readonly reason: string;
}

// A member reattaching (session or relay restart): moves it to the calling relay and replays from seq.
export interface AttachOp {
  readonly kind: typeof OpKind.Attach;
  readonly user: User;
  readonly seq: number;
}

// The member's away state changed; user carries it.
export interface AwayOp {
  readonly kind: typeof OpKind.Away;
  readonly id: string;
  readonly user: User;
}

// The member's account or user modes changed; `user` carries them. Clients see only an account change.
export interface AccountOp {
  readonly kind: typeof OpKind.Account;
  readonly id: string;
  readonly user: User;
}

export type ChannelOp = JoinOp | PartOp | MessageOp | TopicOp | NickOp | QuitOp | AttachOp | AwayOp | AccountOp | ModeOp | KickOp | InviteOp | SetnameOp | HistoryOp;

export interface OpRejected {
  readonly ok: false;
  readonly numeric: string;
  // Without the leading client nick; the session adds it.
  readonly params: readonly string[];
}

export interface OpAccepted {
  readonly ok: true;
  readonly replay: readonly Sequenced[];
  // Replies for the requester beyond success: MODE queries and lists, per-change errors.
  readonly numerics?: readonly OpNumeric[] | undefined;
  // scale: on a join, the relay replica's view after it, so JOIN needs no second request for topic and NAMES.
  readonly view?: ChannelView | undefined;
}

export type OpReply = OpAccepted | OpRejected;

export interface OpRequest<Op extends ChannelOp = ChannelOp> {
  readonly sid: string;
  readonly relay: string;
  readonly op: Op;
}
