import { ERR } from "@nosplit/protocol";

import { DEFAULT_CHANNEL_MODES } from "../../../shared/limits.ts";
import type { JoinOp } from "../../../wire/ops.ts";
import { banned, invites, listed, setInvites } from "../modes/lists.ts";
import type { ChannelStore } from "../store.ts";
import { ACCEPTED, NOTHING, rejected, type OpHandler, type OpResult } from "./types.ts";

// Ergo's order: limit, key, invite-only, bans. An invite lets the joiner past all but the key.
function refusal(store: ChannelStore, op: JoinOp, invited: boolean): OpResult | null {
  const channel = store.setting("name") ?? op.name;
  const limit = store.setting("limit");
  const key = store.setting("key");

  if (!invited && limit !== null && store.count() >= Number(limit)) return rejected(ERR.CHANNELISFULL, channel, "Cannot join channel (+l)");

  if (key !== null && key !== op.key) return rejected(ERR.BADCHANNELKEY, channel, "Cannot join channel (+k)");

  if (!invited && (store.setting("modes") ?? "").includes("i") && !listed(store, "I", op.user)) {
    return rejected(ERR.INVITEONLYCHAN, channel, "Cannot join channel (+i)");
  }

  if (!invited && banned(store, op.user)) return rejected(ERR.BANNEDFROMCHAN, channel, "Cannot join channel (+b)");

  return null;
}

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

    const pending = invites(store);
    const refused = refusal(store, op, pending.includes(sid));

    if (refused !== null) return refused;

    if (pending.includes(sid)) setInvites(store, pending.filter((invited) => invited !== sid));

    // The first joiner of an empty channel gets +o.
    const modes = created ? "o" : "";

    store.put({ sid, relay, user: op.user, modes, joinedAt: now, detachedAt: null });

    const channel = store.setting("name") ?? op.name;

    return { events: [{ kind: "join", id: ctx.id, at: now, sid, from: op.user, channel, modes, relay }], reply: ACCEPTED };
  },
};
