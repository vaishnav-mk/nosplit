import { EventKind } from "../../../../wire/events.ts";
import type { AccountOp } from "../../../../wire/ops.ts";
import { ACCEPTED, NOTHING, type OpHandler } from "../types.ts";

// Stores the member's new account or user modes and tells every relay, so replicas (WHO #chan, NAMES) see +i or +o
// at once. Relays show it to clients only when the account changed (account-notify; replica.ts).
export const account: OpHandler<AccountOp> = {
  apply(ctx, { sid, op }) {
    const member = ctx.store.member(sid);

    if (member === null) return NOTHING;

    ctx.store.put({ ...member, user: op.user });

    return { events: [{ kind: EventKind.Account, id: op.id, at: ctx.now, sid, from: op.user }], reply: ACCEPTED };
  },
};
