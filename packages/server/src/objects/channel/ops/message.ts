import { ERR } from "@nosplit/protocol";

import type { MessageOp } from "../../../wire/ops.ts";
import { ACCEPTED, displayName, rejected, type OpHandler } from "./types.ts";

export const message: OpHandler<MessageOp> = {
  apply(ctx, { sid, op }) {
    const { store, now } = ctx;
    const channel = displayName(ctx);

    if (store.count() === 0) return rejected(ERR.NOSUCHCHANNEL, channel, "No such channel");

    const member = store.member(sid);
    const modes = store.setting("modes") ?? "";
    const voiced = member !== null && member.modes !== "";

    if ((member === null && modes.includes("n")) || (modes.includes("m") && !voiced)) {
      return rejected(ERR.CANNOTSENDTOCHAN, channel, "Cannot send to channel");
    }

    const from = member?.user ?? op.from;
    const event = { kind: "message", id: ctx.id, at: now, sid, from, command: op.command, target: channel, text: op.text, tags: op.tags } as const;

    return { events: [event], reply: ACCEPTED };
  },
};
