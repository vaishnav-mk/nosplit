// Network events: what objects broadcast and sessions render. Each reader checks them against these schemas.
import * as v from "valibot";

import { ChatCommand, EVENT_BASE, EventKind, list, MemberSchema, TagPairsSchema, TopicSchema } from "./base.ts";
import { MonitorEventSchema, SetnameEventSchema } from "./ircv3.ts";
import { InviteEventSchema, KickEventSchema, ModeEventSchema } from "./modes.ts";

export { ChatCommand, EventKind, MemberSchema, TopicSchema, UserSchema, type Member, type TagPairs, type Topic, type User } from "./base.ts";

export const JoinEventSchema = v.object({
  ...EVENT_BASE,
  kind: v.literal(EventKind.Join),
  channel: v.string(),
  // For relay replicas: the joiner's starting membership modes ("o" for the first joiner) and relay.
  modes: v.string(),
  relay: v.string(),
});

export type JoinEvent = v.InferOutput<typeof JoinEventSchema>;

export const PartEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Part), channel: v.string(), reason: v.nullable(v.string()) });

export type PartEvent = v.InferOutput<typeof PartEventSchema>;

export const ChatEventSchema = v.object({
  ...EVENT_BASE,
  kind: v.literal(EventKind.Message),
  command: v.enum(ChatCommand),
  // A channel name or the recipient's nick as the sender typed it.
  target: v.string(),
  text: v.string(),
  tags: TagPairsSchema,
  // STATUSMSG (PRIVMSG @#chan): the prefixes typed, and the only members (sids) who see it.
  status: v.optional(v.string()),
  to: v.optional(list(v.string())),
});

export type ChatEvent = v.InferOutput<typeof ChatEventSchema>;

const TopicEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Topic), channel: v.string(), topic: v.string() });

export type TopicEvent = v.InferOutput<typeof TopicEventSchema>;

const NickEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Nick), nick: v.string() });

export type NickEvent = v.InferOutput<typeof NickEventSchema>;

const QuitEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Quit), reason: v.string() });

export type QuitEvent = v.InferOutput<typeof QuitEventSchema>;

// `from` carries the new away state: from.away is the message, absent when back.
const AwayEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Away) });

export type AwayEvent = v.InferOutput<typeof AwayEventSchema>;

// account-notify: `from` carries the new account (null after logout). Id "account:<sid>:<n>", shared by every channel.
const AccountEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Account) });

export type AccountEvent = v.InferOutput<typeof AccountEventSchema>;

// Delivered only to the killed session, which then quits. `from` is the operator.
export const KillEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Kill), reason: v.string() });

export type KillEvent = v.InferOutput<typeof KillEventSchema>;

// Broadcast to every relay; sessions without user mode +w drop it.
export const WallopsEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Wallops), text: v.string() });

export type WallopsEvent = v.InferOutput<typeof WallopsEventSchema>;

// An unknown kind (a newer peer that didn't bump WIRE_VERSION) fails this, and its reader drops the event.
export const NetworkEventSchema = v.variant("kind", [
  JoinEventSchema,
  PartEventSchema,
  ChatEventSchema,
  TopicEventSchema,
  NickEventSchema,
  QuitEventSchema,
  AwayEventSchema,
  AccountEventSchema,
  KillEventSchema,
  WallopsEventSchema,
  ModeEventSchema,
  KickEventSchema,
  InviteEventSchema,
  SetnameEventSchema,
  MonitorEventSchema,
]);

export type NetworkEvent = v.InferOutput<typeof NetworkEventSchema>;

export const ChannelViewSchema = v.object({
  name: v.string(),
  seq: v.number(),
  topic: v.nullable(TopicSchema),
  members: list(MemberSchema),
  // fixups: flag modes set, sorted ("nst"). Absent from channels on older code; +s/+p hide the channel from non-members.
  modes: v.optional(v.string()),
});

export type ChannelView = v.InferOutput<typeof ChannelViewSchema>;

export const SequencedSchema = v.object({ seq: v.number(), event: NetworkEventSchema });

export type Sequenced = v.InferOutput<typeof SequencedSchema>;
