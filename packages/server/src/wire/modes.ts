import type { ModeChange } from "@nosplit/protocol";

import type { EventBase, EventKind, Member } from "./events.ts";
import type { OpKind } from "./ops.ts";

// Channel modes, KICK and INVITE: ops, events and the extra numerics an accepted op can answer with.

// No changes is a 324/329 query; a list mode change with a null arg lists that list.
export interface ModeOp {
  readonly kind: typeof OpKind.Mode;
  readonly changes: readonly ModeChange[];
}

export interface KickOp {
  readonly kind: typeof OpKind.Kick;
  readonly nick: string;
  readonly reason: string;
}

export interface InviteOp {
  readonly kind: typeof OpKind.Invite;
  // The invitee's current nick and sid, from its Nick object.
  readonly nick: string;
  readonly target: string;
}

// Changes as applied, in order. members: everyone whose prefix modes changed, as they are now.
export interface ModeEvent extends EventBase {
  readonly kind: typeof EventKind.Mode;
  readonly channel: string;
  readonly changes: readonly ModeChange[];
  readonly members: readonly Member[];
}

export interface KickEvent extends EventBase {
  readonly kind: typeof EventKind.Kick;
  readonly channel: string;
  readonly nick: string;
  // The kicked member's sid.
  readonly target: string;
  readonly reason: string;
}

// Shown to the invitee (target) and, with invite-notify, to the sids in `to` (the channel's other ops).
export interface InviteEvent extends EventBase {
  readonly kind: typeof EventKind.Invite;
  readonly channel: string;
  readonly nick: string;
  readonly target: string;
  readonly to: readonly string[];
}

export interface OpNumeric {
  readonly numeric: string;
  // Without the leading client nick.
  readonly params: readonly string[];
}

// Session -> relay: hand an INVITE to the invitee's relay (from its Nick object's owner record).
export interface InviteDelivery {
  readonly relay: string;
  readonly event: InviteEvent;
}
