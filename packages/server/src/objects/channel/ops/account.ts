import type { AccountOp } from "../../../wire/ops.ts";
import { ACCEPTED, NOTHING, type OpHandler } from "./types.ts";

// Stores the member's new account or user modes; a new account is an event (account-notify).
export const account: OpHandler<AccountOp> = {
  apply(ctx, { sid, op }) {
    const member = ctx.store.member(sid);

    if (member === null) return NOTHING;

    ctx.store.put({ ...member, user: op.user });

    if (member.user.account === op.user.account) return NOTHING;

    return { events: [{ kind: "account", id: op.id, at: ctx.now, sid, from: op.user }], reply: ACCEPTED };
  },
};
