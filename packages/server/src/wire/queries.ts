import * as v from "valibot";

import { list, UserSchema } from "./base.ts";

// Request and reply types for WHO, WHOIS, WHOWAS, AWAY and LUSERS (see REPLIES in frames.ts).

export const NickOwnerSchema = v.object({
  sid: v.string(),
  relay: v.string(),
  user: UserSchema,
  since: v.number(),
  // Finished registration; WHO masks and LUSERS count only registered users.
  registered: v.optional(v.boolean()),
});

export type NickOwner = v.InferOutput<typeof NickOwnerSchema>;

export const AwayRequestSchema = v.object({
  id: v.string(),
  // The session's user with its new away state.
  user: UserSchema,
});

export type AwayRequest = v.InferOutput<typeof AwayRequestSchema>;

export const PresenceSchema = v.object({ user: UserSchema });

export type Presence = v.InferOutput<typeof PresenceSchema>;

export const WhoQuerySchema = v.object({ mask: v.string() });

export type WhoQuery = v.InferOutput<typeof WhoQuerySchema>;

export const DmOutcomeSchema = v.object({
  ok: v.boolean(),
  // The recipient's away message, for RPL_AWAY on PRIVMSG.
  away: v.optional(v.string()),
});

export type DmOutcome = v.InferOutput<typeof DmOutcomeSchema>;

const ProfileChannelSchema = v.object({
  name: v.string(),
  // The member's prefix modes, highest first.
  modes: v.string(),
  // The channel's modes when the relay knows them (+s/+p hide it from WHOIS).
  channelModes: v.optional(v.string()),
});

export type ProfileChannel = v.InferOutput<typeof ProfileChannelSchema>;

// What the target's relay knows about one of its sessions (relay to relay RPC).
export interface SessionProfile {
  readonly channels: readonly ProfileChannel[];
  readonly signon?: number | undefined;
  // Last PRIVMSG or NOTICE, for idle time.
  readonly active?: number | undefined;
}

export const WhowasEntrySchema = v.object({
  user: UserSchema,
  // When the nick was released.
  at: v.number(),
});

export type WhowasEntry = v.InferOutput<typeof WhowasEntrySchema>;

// fixups: the welcome burst takes a relay-cached answer; the LUSERS command always counts afresh.
export const LusersQuerySchema = v.object({ cached: v.optional(v.boolean()) });

export type LusersQuery = v.InferOutput<typeof LusersQuerySchema>;

// One user shard's share of LUSERS (RPC).
export interface UserCounts {
  readonly users: number;
  readonly invisible: number;
  readonly unregistered: number;
  readonly opers: number;
}

// The "directory" object's part of LUSERS: channels formed and the peak user count (RPC).
export interface LusersSummary {
  readonly channels: number;
  readonly max: number;
}

export const LusersSchema = v.object({
  users: v.number(),
  invisible: v.number(),
  unregistered: v.number(),
  opers: v.number(),
  channels: v.number(),
  max: v.number(),
});

export type Lusers = v.InferOutput<typeof LusersSchema>;

export const ProfileSchema = v.object({ owner: NickOwnerSchema, channels: list(ProfileChannelSchema), signon: v.number(), active: v.number() });

export type Profile = v.InferOutput<typeof ProfileSchema>;
