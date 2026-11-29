import { ERR } from "@nosplit/protocol";

import { MemberMode } from "../../../../shared/irc/limits.ts";
import { EventKind } from "../../../../wire/events.ts";
import type { KickOp } from "../../../../wire/modes.ts";
import { ACCEPTED, displayName, rejected, type OpHandler } from "../types.ts";

export const kick: OpHandler<KickOp> = {
  apply(ctx, { sid, op }) {
    const { store, now } = ctx;
    const channel = displayName(ctx);

    if (store.count() === 0) return rejected(ERR.NOSUCHCHANNEL, channel, "No such channel");

    const member = store.member(sid);

    if (member === null) return rejected(ERR.NOTONCHANNEL, channel, "You're not on that channel");

    if (!member.modes.includes(MemberMode.Op)) return rejected(ERR.CHANOPRIVSNEEDED, channel, "You're not channel operator");

    const target = store.memberByNick(op.nick);

    if (target === null) return rejected(ERR.USERNOTINCHANNEL, op.nick, channel, "They aren't on that channel");

    store.remove(target.sid);

    const event = { kind: EventKind.Kick, id: ctx.id, at: now, sid, from: member.user, channel, nick: target.user.nick, target: target.sid, reason: op.reason } as const;

    return { events: [event], reply: ACCEPTED };
  },
};
