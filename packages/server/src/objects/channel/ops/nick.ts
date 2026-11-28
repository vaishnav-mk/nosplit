import type { NickOp } from "../../../wire/ops.ts";
import { ACCEPTED, NOTHING, type OpHandler } from "./types.ts";

export const nick: OpHandler<NickOp> = {
  apply(ctx, { sid, op }) {
    const member = ctx.store.member(sid);

    if (member === null) return NOTHING;

    ctx.store.put({ ...member, user: op.user });

    return { events: [{ kind: "nick", id: op.id, at: ctx.now, sid, from: member.user, nick: op.user.nick }], reply: ACCEPTED };
  },
};
