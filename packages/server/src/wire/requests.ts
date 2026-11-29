import * as v from "valibot";

import { list, UserSchema } from "./base.ts";
import { ChatEventSchema } from "./events.ts";
import { ChannelOpSchema } from "./ops.ts";

// Bodies of session -> relay requests and their plain replies; frames.ts maps each RequestKind to them.

export const JoinedSchema = v.object({ name: v.string(), seq: v.number() });

export type Joined = v.InferOutput<typeof JoinedSchema>;

export const HelloSchema = v.object({
  sid: v.string(),
  // Channels the session is in, for reattach after a relay restart.
  channels: list(JoinedSchema),
  // Null until the session holds a nick.
  user: v.nullable(UserSchema),
  // presence: finished registration (older sessions: assumed once they hold a nick), and MONITOR targets to watch again.
  registered: v.optional(v.boolean()),
  monitor: v.optional(list(v.string())),
});

export type Hello = v.InferOutput<typeof HelloSchema>;

export const NickClaimSchema = v.object({ id: v.string(), user: UserSchema, old: v.nullable(v.string()) });

export type NickClaim = v.InferOutput<typeof NickClaimSchema>;

export const ChannelRequestSchema = v.object({
  channel: v.string(),
  op: ChannelOpSchema,
  // limits: false when the session shows no NAMES after a JOIN (draft/no-implicit-names), so the join reply
  // carries no member list: in a channel of 50k that list is megabytes per join.
  names: v.optional(v.boolean()),
});

export type ChannelRequest = v.InferOutput<typeof ChannelRequestSchema>;

export const DirectMessageSchema = v.object({ to: v.string(), event: ChatEventSchema });

export type DirectMessage = v.InferOutput<typeof DirectMessageSchema>;

export const NameQuerySchema = v.object({ name: v.string() });

export type NameQuery = v.InferOutput<typeof NameQuerySchema>;

export const QuitRequestSchema = v.object({ reason: v.string() });

export type QuitRequest = v.InferOutput<typeof QuitRequestSchema>;

export const OutcomeSchema = v.object({ ok: v.boolean() });

export type Outcome = v.InferOutput<typeof OutcomeSchema>;

export const CountsSchema = v.object({ users: v.number(), channels: v.number() });

export type Counts = v.InferOutput<typeof CountsSchema>;

export const ListEntrySchema = v.object({
  name: v.string(),
  users: v.number(),
  topic: v.string(),
  // +s: LIST shows it to members only.
  secret: v.optional(v.boolean()),
});

export type ListEntry = v.InferOutput<typeof ListEntrySchema>;

export const EmptySchema = v.object({ empty: v.optional(v.never()) });

export type Empty = v.InferOutput<typeof EmptySchema>;
