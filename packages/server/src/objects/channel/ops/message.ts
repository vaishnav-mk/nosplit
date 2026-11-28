import { ERR, parseCtcp } from "@nosplit/protocol";

import { PREFIX_CHARS, PREFIX_MODES } from "../../../shared/limits.ts";
import type { MessageOp } from "../../../wire/ops.ts";
import { banned } from "../modes/lists.ts";
import type { StoredMember } from "../store.ts";
import { ACCEPTED, displayName, rejected, type OpHandler } from "./types.ts";

// STATUSMSG reaches members holding the lowest prefix typed or higher (Ergo: "@+#chan" goes to +v and up).
function statusTargets(members: readonly StoredMember[], status: string): readonly string[] {
  const rank = Math.max(...[...status].map((char) => PREFIX_CHARS.indexOf(char)));

  return members
    .values()
    .filter((member) => [...member.modes].some((mode) => PREFIX_MODES.indexOf(mode) <= rank))
    .map((member) => member.sid)
    .toArray();
}

export const message: OpHandler<MessageOp> = {
  apply(ctx, { sid, op }) {
    const { store, now } = ctx;
    const channel = displayName(ctx);

    if (store.count() === 0) return rejected(ERR.NOSUCHCHANNEL, channel, "No such channel");

    const member = store.member(sid);
    const modes = store.setting("modes") ?? "";
    const voiced = member !== null && member.modes !== "";
    const from = member?.user ?? op.from;
    const ctcp = parseCtcp(op.text);

    if (
      (member === null && modes.includes("n")) ||
      (modes.includes("m") && !voiced) ||
      (!voiced && banned(store, from)) ||
      (modes.includes("C") && ctcp !== null && ctcp.command.toUpperCase() !== "ACTION")
    ) {
      return rejected(ERR.CANNOTSENDTOCHAN, channel, "Cannot send to channel");
    }

    const base = { kind: "message", id: ctx.id, at: now, sid, from, command: op.command, target: channel, text: op.text, tags: op.tags } as const;
    const event = op.status === undefined ? base : { ...base, status: op.status, to: statusTargets(store.members(), op.status) };

    return { events: [event], reply: ACCEPTED };
  },
};
