import { ERR } from "@nosplit/protocol";

import { DEFAULT_CHANNEL_MODES } from "../../../shared/limits.ts";
import type { JoinOp } from "../../../wire/ops.ts";
import { ACCEPTED, NOTHING, rejected, type OpHandler } from "./types.ts";

export const join: OpHandler<JoinOp> = {
  apply(ctx, { sid, relay, op }) {
    const { store, now } = ctx;

    if (store.member(sid) !== null) return NOTHING;

    const created = store.count() === 0;

    if (created) {
      store.set("name", op.name);
      store.set("modes", DEFAULT_CHANNEL_MODES);
      store.set("created", String(now));
    }

    const key = store.setting("key");

    if (key !== null && key !== op.key) return rejected(ERR.BADCHANNELKEY, store.setting("name") ?? op.name, "Cannot join channel (+k)");

    // The first joiner of an empty channel gets +o.
    const modes = created ? "o" : "";

    store.put({ sid, relay, user: op.user, modes, joinedAt: now, detachedAt: null });

    const channel = store.setting("name") ?? op.name;

    return { events: [{ kind: "join", id: ctx.id, at: now, sid, from: op.user, channel, modes, relay }], reply: ACCEPTED };
  },
};
