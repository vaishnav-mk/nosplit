import { ERR } from "@nosplit/protocol";

import { CHANNEL_MODES } from "../../../../shared/irc/limits.ts";
import { EventKind } from "../../../../wire/events.ts";
import type { ModeOp } from "../../../../wire/modes.ts";
import { applyModes } from "../../modes/apply.ts";
import { modeIs } from "../../modes/query.ts";
import { displayName, rejected, type OpHandler } from "../types.ts";

export const mode: OpHandler<ModeOp> = {
  apply(ctx, { sid, op }) {
    const { store, now } = ctx;
    const channel = displayName(ctx);

    if (store.count() === 0) return rejected(ERR.NOSUCHCHANNEL, channel, "No such channel");

    const sender = store.member(sid);

    if (op.changes.length === 0) return { events: [], reply: { ok: true, replay: [], numerics: modeIs(store, channel, sender !== null) } };

    const { applied, numerics, members } = applyModes({ store, channel, sender, changes: op.changes, now });
    // Like Ergo, flag changes that changed nothing and said nothing answer with the current modes; prefix no-ops stay silent.
    const unchanged = applied.length + numerics.length === 0 && op.changes.every((change) => CHANNEL_MODES.flags.includes(change.mode));
    const reply = { ok: true, replay: [], numerics: unchanged ? modeIs(store, channel, sender !== null) : numerics } as const;

    if (sender === null || applied.length === 0) return { events: [], reply };

    return { events: [{ kind: EventKind.Mode, id: ctx.id, at: now, sid, from: sender.user, channel, changes: applied, members }], reply };
  },
};
