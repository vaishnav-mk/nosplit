import { RPL } from "@nosplit/protocol";

import { AWAYLEN } from "../../shared/irc/limits.ts";
import { RequestKind } from "../../wire/frames.ts";
import type { Command } from "../command.ts";

export const commands: readonly Command[] = [
  {
    // https://modern.ircdocs.horse/#away-message: no parameter or an empty one means back.
    name: "AWAY",
    min: 0,
    registered: true,
    async handle(ctx, msg) {
      const { state } = ctx;
      const text = (msg.params[0] ?? "").slice(0, AWAYLEN);

      state.away = text === "" ? null : text;

      const user = state.user;

      if (user !== null) await ctx.request(RequestKind.Away, { id: state.nextId("away"), user });

      if (state.away === null) ctx.numeric(RPL.UNAWAY, "You are no longer marked as being away");
      else ctx.numeric(RPL.NOWAWAY, "You have been marked as being away");
    },
  },
];
