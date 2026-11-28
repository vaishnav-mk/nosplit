import { ERR } from "@nosplit/protocol";

import type { ModeOp } from "../../../wire/modes.ts";
import { applyModes } from "../modes/apply.ts";
import { modeIs } from "../modes/query.ts";
import { displayName, rejected, type OpHandler } from "./types.ts";

export const mode: OpHandler<ModeOp> = {
  apply(ctx, { sid, op }) {
    const { store, now } = ctx;
    const channel = displayName(ctx);

    if (store.count() === 0) return rejected(ERR.NOSUCHCHANNEL, channel, "No such channel");

    const sender = store.member(sid);

    if (op.changes.length === 0) return { events: [], reply: { ok: true, replay: [], numerics: modeIs(store, channel, sender !== null) } };

    const { applied, numerics, members } = applyModes({ store, channel, sender, changes: op.changes, now });
    // Like Ergo, a MODE that changed nothing and said nothing answers with the current modes.
    const reply = { ok: true, replay: [], numerics: applied.length + numerics.length === 0 ? modeIs(store, channel, sender !== null) : numerics } as const;

    if (sender === null || applied.length === 0) return { events: [], reply };

    return { events: [{ kind: "mode", id: ctx.id, at: now, sid, from: sender.user, channel, changes: applied, members }], reply };
  },
};
