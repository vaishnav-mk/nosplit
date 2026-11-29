import { EventKind } from "../../../../wire/events.ts";
import type { QuitOp } from "../../../../wire/ops.ts";
import { ACCEPTED, NOTHING, type OpHandler } from "../types.ts";

export const quit: OpHandler<QuitOp> = {
  apply(ctx, { sid, relay, op }) {
    const member = ctx.store.member(sid);

    // A relay quits only its own members (the sweep passes ""): a session that moved to another relay must not be
    // quit by the relay it left, whose socket close or relink comes later.
    if (member === null || (relay !== "" && member.relay !== relay)) return NOTHING;

    ctx.store.remove(sid);

    return { events: [{ kind: EventKind.Quit, id: op.id, at: ctx.now, sid, from: member.user, reason: op.reason }], reply: ACCEPTED };
  },
};
