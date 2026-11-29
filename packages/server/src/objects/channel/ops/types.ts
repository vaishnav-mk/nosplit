import type { NetworkEvent } from "../../../wire/events.ts";
import type { ChannelOp, OpAccepted, OpKind, OpRejected, OpReply, OpRequest } from "../../../wire/ops.ts";
import { Setting, type ChannelStore } from "../store/store.ts";

export interface OpContext {
  readonly store: ChannelStore;
  readonly now: number;
  // The folded object name, for replies about a channel with no display name yet.
  readonly folded: string;
  // A fresh id for the event this op produces.
  readonly id: string;
}

export interface OpResult {
  readonly events: readonly NetworkEvent[];
  readonly reply: OpReply;
}

// One op: validate against the store, write it, return the events to broadcast and the requester's reply.
export interface OpHandler<Op extends ChannelOp> {
  apply(ctx: OpContext, request: OpRequest<Op>): OpResult;
}

export type OpHandlers = { readonly [K in OpKind]: OpHandler<Extract<ChannelOp, { kind: K }>> };

export const ACCEPTED: OpAccepted = { ok: true, replay: [] };

export const NOTHING: OpResult = { events: [], reply: ACCEPTED };

export function rejected(numeric: string, ...params: readonly string[]): OpResult {
  const reply: OpRejected = { ok: false, numeric, params };

  return { events: [], reply };
}

export function displayName(ctx: OpContext): string {
  return ctx.store.setting(Setting.Name) ?? ctx.folded;
}
