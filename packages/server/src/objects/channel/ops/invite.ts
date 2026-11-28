import { ERR } from "@nosplit/protocol";

import type { InviteOp } from "../../../wire/modes.ts";
import { invites, setInvites } from "../modes/lists.ts";
import { ACCEPTED, displayName, rejected, type OpHandler } from "./types.ts";

// Pending invites kept per channel; the oldest go first past this.
const MAX_INVITES = 100;

export const invite: OpHandler<InviteOp> = {
  apply(ctx, { sid, op }) {
    const { store, now } = ctx;
    const channel = displayName(ctx);

    if (store.count() === 0) return rejected(ERR.NOSUCHCHANNEL, channel, "No such channel");

    const member = store.member(sid);

    if (member === null) return rejected(ERR.NOTONCHANNEL, channel, "You're not on that channel");

    const chanop = member.modes.includes("o");

    if ((store.setting("modes") ?? "").includes("i") && !chanop) return rejected(ERR.CHANOPRIVSNEEDED, channel, "You're not channel operator");

    if (store.member(op.target) !== null) return rejected(ERR.USERONCHANNEL, op.nick, channel, "is already on channel");

    setInvites(store, [...invites(store).filter((invited) => invited !== op.target), op.target].slice(-MAX_INVITES));

    // invite-notify: the other ops hear of it (https://ircv3.net/specs/extensions/invite-notify).
    const to = store
      .members()
      .values()
      .filter((other) => other.sid !== sid && other.modes.includes("o"))
      .map((other) => other.sid)
      .toArray();

    const event = { kind: "invite", id: ctx.id, at: now, sid, from: member.user, channel, nick: op.nick, target: op.target, to } as const;

    return { events: [event], reply: ACCEPTED };
  },
};
