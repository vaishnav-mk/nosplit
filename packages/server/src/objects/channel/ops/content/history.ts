import { ERR } from "@nosplit/protocol";

import type { HistoryOp } from "../../../../wire/ircv3.ts";
import { queryHistory } from "../../store/history.ts";
import { displayName, rejected, type OpHandler } from "../types.ts";

// CHATHISTORY for members only; the answer rides back as the reply's replay and changes nothing.
export const history: OpHandler<HistoryOp> = {
  apply(ctx, { sid, op }) {
    if (ctx.store.member(sid) === null) return rejected(ERR.NOTONCHANNEL, displayName(ctx), "You're not on that channel");

    return { events: [], reply: { ok: true, replay: queryHistory(ctx.store, op.query) } };
  },
};
