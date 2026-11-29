import { ERR } from "@nosplit/protocol";

import { EventKind } from "../../../../wire/events.ts";
import type { PartOp } from "../../../../wire/ops.ts";
import { ACCEPTED, displayName, rejected, type OpHandler } from "../types.ts";

export const part: OpHandler<PartOp> = {
  apply(ctx, { sid, op }) {
    const { store, now } = ctx;
    const channel = displayName(ctx);
    const member = store.member(sid);

    if (member === null) {
      return store.count() === 0
        ? rejected(ERR.NOSUCHCHANNEL, channel, "No such channel")
        : rejected(ERR.NOTONCHANNEL, channel, "You're not on that channel");
    }

    store.remove(sid);

    return { events: [{ kind: EventKind.Part, id: ctx.id, at: now, sid, from: member.user, channel, reason: op.reason }], reply: ACCEPTED };
  },
};
