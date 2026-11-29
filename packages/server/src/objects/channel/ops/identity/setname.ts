import { EventKind } from "../../../../wire/events.ts";
import type { SetnameOp } from "../../../../wire/ircv3.ts";
import { ACCEPTED, NOTHING, type OpHandler } from "../types.ts";

export const setname: OpHandler<SetnameOp> = {
  apply(ctx, { sid, op }) {
    const member = ctx.store.member(sid);

    if (member === null) return NOTHING;

    ctx.store.put({ ...member, user: op.user });

    return { events: [{ kind: EventKind.Setname, id: op.id, at: ctx.now, sid, from: op.user }], reply: ACCEPTED };
  },
};
