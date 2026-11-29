import * as v from "valibot";

import { ChatCommand, list, OpKind, TagPairsSchema, UserSchema } from "./base.ts";
import { ChannelViewSchema, SequencedSchema } from "./events.ts";
import { HistoryOpSchema, SetnameOpSchema } from "./ircv3.ts";
import { InviteOpSchema, KickOpSchema, ModeOpSchema, OpNumericSchema } from "./modes.ts";

export { OpKind } from "./base.ts";

export const JoinOpSchema = v.object({
  kind: v.literal(OpKind.Join),
  // The name as the joiner typed it; the first joiner's spelling becomes the channel's display name.
  name: v.string(),
  user: UserSchema,
  key: v.nullable(v.string()),
});

export type JoinOp = v.InferOutput<typeof JoinOpSchema>;

const PartOpSchema = v.object({ kind: v.literal(OpKind.Part), reason: v.nullable(v.string()) });

export type PartOp = v.InferOutput<typeof PartOpSchema>;

export const MessageOpSchema = v.object({
  kind: v.literal(OpKind.Message),
  // Carried because a -n channel takes messages from non-members.
  from: UserSchema,
  command: v.enum(ChatCommand),
  text: v.string(),
  tags: TagPairsSchema,
  // STATUSMSG: the prefixes before the channel name ("@" in PRIVMSG @#chan).
  status: v.optional(v.string()),
});

export type MessageOp = v.InferOutput<typeof MessageOpSchema>;

const TopicOpSchema = v.object({ kind: v.literal(OpKind.Topic), topic: v.string() });

export type TopicOp = v.InferOutput<typeof TopicOpSchema>;

const NickOpSchema = v.object({ kind: v.literal(OpKind.Nick), id: v.string(), user: UserSchema });

export type NickOp = v.InferOutput<typeof NickOpSchema>;

const QuitOpSchema = v.object({ kind: v.literal(OpKind.Quit), id: v.string(), reason: v.string() });

export type QuitOp = v.InferOutput<typeof QuitOpSchema>;

// A member reattaching (session or relay restart): moves it to the calling relay and replays from seq.
const AttachOpSchema = v.object({ kind: v.literal(OpKind.Attach), user: UserSchema, seq: v.number() });

export type AttachOp = v.InferOutput<typeof AttachOpSchema>;

// The member's away state changed; user carries it.
const AwayOpSchema = v.object({ kind: v.literal(OpKind.Away), id: v.string(), user: UserSchema });

export type AwayOp = v.InferOutput<typeof AwayOpSchema>;

// The member's account or user modes changed; `user` carries them. Clients see only an account change.
const AccountOpSchema = v.object({ kind: v.literal(OpKind.Account), id: v.string(), user: UserSchema });

export type AccountOp = v.InferOutput<typeof AccountOpSchema>;

// An unknown kind (a newer relay that didn't bump WIRE_VERSION) fails this, and the channel answers 400.
export const ChannelOpSchema = v.variant("kind", [
  JoinOpSchema,
  PartOpSchema,
  MessageOpSchema,
  TopicOpSchema,
  NickOpSchema,
  QuitOpSchema,
  AttachOpSchema,
  AwayOpSchema,
  AccountOpSchema,
  ModeOpSchema,
  KickOpSchema,
  InviteOpSchema,
  SetnameOpSchema,
  HistoryOpSchema,
]);

export type ChannelOp = v.InferOutput<typeof ChannelOpSchema>;

// What a channel needs to answer an op it can't read: its kind, and the command of a message, for the 400.
export const OpLabelSchema = v.object({ kind: v.string(), command: v.optional(v.string()) });

export type OpLabel = v.InferOutput<typeof OpLabelSchema>;

const OpRejectedSchema = v.object({
  ok: v.literal(false),
  numeric: v.string(),
  // Without the leading client nick; the session adds it.
  params: list(v.string()),
});

export type OpRejected = v.InferOutput<typeof OpRejectedSchema>;

const OpAcceptedSchema = v.object({
  ok: v.literal(true),
  replay: list(SequencedSchema),
  // Replies for the requester beyond success: MODE queries and lists, per-change errors.
  numerics: v.optional(list(OpNumericSchema)),
  // scale: on a join, the relay replica's view after it, so JOIN needs no second request for topic and NAMES.
  view: v.optional(ChannelViewSchema),
});

export type OpAccepted = v.InferOutput<typeof OpAcceptedSchema>;

export const OpReplySchema = v.variant("ok", [OpAcceptedSchema, OpRejectedSchema]);

export type OpReply = v.InferOutput<typeof OpReplySchema>;

export interface OpRequest<Op extends ChannelOp = ChannelOp> {
  readonly sid: string;
  readonly relay: string;
  readonly op: Op;
}
