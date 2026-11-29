import { EventKind } from "../../../../wire/events.ts";
import type { AwayOp } from "../../../../wire/ops.ts";
import { ACCEPTED, NOTHING, type OpHandler } from "../types.ts";

// Stores the member's new away state and tells the channel (away-notify, WHO's H/G flag).
export const away: OpHandler<AwayOp> = {
  apply(ctx, { sid, op }) {
    const member = ctx.store.member(sid);

    if (member === null) return NOTHING;

    ctx.store.put({ ...member, user: op.user });

    return { events: [{ kind: EventKind.Away, id: op.id, at: ctx.now, sid, from: op.user }], reply: ACCEPTED };
  },
};
