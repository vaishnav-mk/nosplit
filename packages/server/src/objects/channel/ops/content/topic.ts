import { ERR, formatSource } from "@nosplit/protocol";

import { ChannelMode, MemberMode } from "../../../../shared/irc/limits.ts";
import { EventKind, type Topic } from "../../../../wire/events.ts";
import type { TopicOp } from "../../../../wire/ops.ts";
import { Setting } from "../../store/store.ts";
import { ACCEPTED, displayName, rejected, type OpHandler } from "../types.ts";

export const topic: OpHandler<TopicOp> = {
  apply(ctx, { sid, op }) {
    const { store, now } = ctx;
    const channel = displayName(ctx);

    if (store.count() === 0) return rejected(ERR.NOSUCHCHANNEL, channel, "No such channel");

    const member = store.member(sid);

    if (member === null) return rejected(ERR.NOTONCHANNEL, channel, "You're not on that channel");

    if ((store.setting(Setting.Modes) ?? "").includes(ChannelMode.TopicLock) && !member.modes.includes(MemberMode.Op)) {
      return rejected(ERR.CHANOPRIVSNEEDED, channel, "You're not channel operator");
    }

    const { user } = member;
    const value: Topic = { text: op.topic, by: formatSource({ nick: user.nick, user: user.user, host: user.host }), at: now };

    store.set(Setting.Topic, op.topic === "" ? null : JSON.stringify(value));

    return { events: [{ kind: EventKind.Topic, id: ctx.id, at: now, sid, from: user, channel, topic: op.topic }], reply: ACCEPTED };
  },
};
