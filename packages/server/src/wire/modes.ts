import type { ModeChange } from "@nosplit/protocol";
import * as v from "valibot";

import { EVENT_BASE, EventKind, list, MemberSchema, OpKind } from "./base.ts";

// Channel modes, KICK and INVITE: ops, events and the extra numerics an accepted op can answer with.

const ModeChangeSchema = v.object({ add: v.boolean(), mode: v.string(), arg: v.nullable(v.string()) }) satisfies v.GenericSchema<ModeChange>;

// No changes is a 324/329 query; a list mode change with a null arg lists that list.
export const ModeOpSchema = v.object({ kind: v.literal(OpKind.Mode), changes: list(ModeChangeSchema) });

export type ModeOp = v.InferOutput<typeof ModeOpSchema>;

export const KickOpSchema = v.object({ kind: v.literal(OpKind.Kick), nick: v.string(), reason: v.string() });

export type KickOp = v.InferOutput<typeof KickOpSchema>;

export const InviteOpSchema = v.object({
  kind: v.literal(OpKind.Invite),
  // The invitee's current nick and sid, from its Nick object.
  nick: v.string(),
  target: v.string(),
});

export type InviteOp = v.InferOutput<typeof InviteOpSchema>;

// Changes as applied, in order. members: everyone whose prefix modes changed, as they are now.
export const ModeEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Mode), channel: v.string(), changes: list(ModeChangeSchema), members: list(MemberSchema) });

export type ModeEvent = v.InferOutput<typeof ModeEventSchema>;

export const KickEventSchema = v.object({
  ...EVENT_BASE,
  kind: v.literal(EventKind.Kick),
  channel: v.string(),
  nick: v.string(),
  // The kicked member's sid.
  target: v.string(),
  reason: v.string(),
});

export type KickEvent = v.InferOutput<typeof KickEventSchema>;

// Shown to the invitee (target) and, with invite-notify, to the sids in `to` (the channel's other ops).
export const InviteEventSchema = v.object({ ...EVENT_BASE, kind: v.literal(EventKind.Invite), channel: v.string(), nick: v.string(), target: v.string(), to: list(v.string()) });

export type InviteEvent = v.InferOutput<typeof InviteEventSchema>;

export const OpNumericSchema = v.object({
  numeric: v.string(),
  // Without the leading client nick.
  params: list(v.string()),
});

export type OpNumeric = v.InferOutput<typeof OpNumericSchema>;

// Session -> relay: hand an INVITE to the invitee's relay (from its Nick object's owner record).
export const InviteDeliverySchema = v.object({ relay: v.string(), event: InviteEventSchema });

export type InviteDelivery = v.InferOutput<typeof InviteDeliverySchema>;
