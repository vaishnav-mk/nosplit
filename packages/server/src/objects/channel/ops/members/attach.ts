import { ERR } from "@nosplit/protocol";

import type { AttachOp } from "../../../../wire/ops.ts";
import { displayName, rejected, type OpHandler } from "../types.ts";

const REPLAY_LIMIT = 500;

// Silent: the member was never gone as far as anyone else can see.
export const attach: OpHandler<AttachOp> = {
  apply(ctx, { sid, relay, op }) {
    const member = ctx.store.member(sid);

    if (member === null) return rejected(ERR.NOTONCHANNEL, displayName(ctx), "You're not on that channel");

    ctx.store.put({ ...member, relay, user: op.user, detachedAt: null });

    return { events: [], reply: { ok: true, replay: ctx.store.since(op.seq, REPLAY_LIMIT) } };
  },
};
