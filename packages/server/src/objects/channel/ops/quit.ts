import type { QuitOp } from "../../../wire/ops.ts";
import { ACCEPTED, NOTHING, type OpHandler } from "./types.ts";

export const quit: OpHandler<QuitOp> = {
  apply(ctx, { sid, op }) {
    const member = ctx.store.member(sid);

    if (member === null) return NOTHING;

    ctx.store.remove(sid);

    return { events: [{ kind: "quit", id: op.id, at: ctx.now, sid, from: member.user, reason: op.reason }], reply: ACCEPTED };
  },
};
