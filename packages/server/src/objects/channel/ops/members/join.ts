import { ERR } from "@nosplit/protocol";

import { ChannelMode, DEFAULT_CHANNEL_MODES, MemberMode } from "../../../../shared/irc/limits.ts";
import { EventKind } from "../../../../wire/events.ts";
import type { JoinOp } from "../../../../wire/ops.ts";
import { banned, invites, listed, setInvites } from "../../modes/lists.ts";
import { Setting, type ChannelStore } from "../../store/store.ts";
import { ACCEPTED, NOTHING, rejected, type OpHandler, type OpResult } from "../types.ts";

// Ergo's order: limit, key, invite-only, bans. An invite lets the joiner past all but the key.
function refusal(store: ChannelStore, op: JoinOp, invited: boolean): OpResult | null {
  const channel = store.setting(Setting.Name) ?? op.name;
  const limit = store.setting(Setting.Limit);
  const key = store.setting(Setting.Key);

  if (!invited && limit !== null && store.count() >= Number(limit)) return rejected(ERR.CHANNELISFULL, channel, "Cannot join channel (+l)");

  if (key !== null && key !== op.key) return rejected(ERR.BADCHANNELKEY, channel, "Cannot join channel (+k)");

  if (!invited && (store.setting(Setting.Modes) ?? "").includes(ChannelMode.InviteOnly) && !listed(store, ChannelMode.InviteExcept, op.user)) {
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
      store.set(Setting.Name, op.name);
      store.set(Setting.Modes, DEFAULT_CHANNEL_MODES);
      store.set(Setting.Created, String(now));
    }

    const pending = invites(store);
    const refused = refusal(store, op, pending.includes(sid));

    if (refused !== null) return refused;

    if (pending.includes(sid)) setInvites(store, pending.filter((invited) => invited !== sid));

    // The first joiner of an empty channel gets +o.
    const modes = created ? MemberMode.Op : "";

    store.put({ sid, relay, user: op.user, modes, joinedAt: now, detachedAt: null });

    const channel = store.setting(Setting.Name) ?? op.name;

    return { events: [{ kind: EventKind.Join, id: ctx.id, at: now, sid, from: op.user, channel, modes, relay }], reply: ACCEPTED };
  },
};
