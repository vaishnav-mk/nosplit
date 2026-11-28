import type { Sequenced, TagPairs, User } from "./events.ts";

// Ops a session asks a channel to apply. The relay adds the sender's sid; the channel knows the relay from the link.

export interface JoinOp {
  readonly kind: "join";
  // The name as the joiner typed it; the first joiner's spelling becomes the channel's display name.
  readonly name: string;
  readonly user: User;
  readonly key: string | null;
}

export interface PartOp {
  readonly kind: "part";
  readonly reason: string | null;
}

export interface MessageOp {
  readonly kind: "message";
  // Carried because a -n channel takes messages from non-members.
  readonly from: User;
  readonly command: "PRIVMSG" | "NOTICE";
  readonly text: string;
  readonly tags: TagPairs;
}

export interface TopicOp {
  readonly kind: "topic";
  readonly topic: string;
}

export interface NickOp {
  readonly kind: "nick";
  readonly id: string;
  readonly user: User;
}

export interface QuitOp {
  readonly kind: "quit";
  readonly id: string;
  readonly reason: string;
}

// A member reattaching (session or relay restart): moves it to the calling relay and replays from seq.
export interface AttachOp {
  readonly kind: "attach";
  readonly user: User;
  readonly seq: number;
}

export type ChannelOp = JoinOp | PartOp | MessageOp | TopicOp | NickOp | QuitOp | AttachOp;

export type OpKind = ChannelOp["kind"];

export interface OpRejected {
  readonly ok: false;
  readonly numeric: string;
  // Without the leading client nick; the session adds it.
  readonly params: readonly string[];
}

export interface OpAccepted {
  readonly ok: true;
  readonly replay: readonly Sequenced[];
}

export type OpReply = OpAccepted | OpRejected;

export interface OpRequest<Op extends ChannelOp = ChannelOp> {
  readonly sid: string;
  readonly relay: string;
  readonly op: Op;
}
