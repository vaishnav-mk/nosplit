import { ERR, message } from "@nosplit/protocol";

import { capList, CapSubcommand, IMPLICIT_302, requestCaps } from "../../session/registration/caps.ts";
import type { Command } from "../command.ts";

// https://ircv3.net/specs/extensions/capability-negotiation
export const commands: readonly Command[] = [
  {
    name: "CAP",
    min: 1,
    registered: false,
    async handle(ctx, msg) {
      const { state } = ctx;
      const sub = (msg.params[0] ?? "").toUpperCase();
      const arg = msg.params[1] ?? "";
      const reply = (...params: readonly string[]) => ctx.send(message("CAP", [state.target, ...params], ctx.server.name));

      if (sub === CapSubcommand.Ls) {
        if (!state.registered) state.negotiating = true;

        if (Number(arg) >= 302) {
          state.capVersion = 302;

          for (const cap of IMPLICIT_302) state.caps.add(cap);
        }

        reply(CapSubcommand.Ls, capList(state.capVersion));

        return;
      }

      if (sub === CapSubcommand.List) {
        reply(CapSubcommand.List, [...state.caps].join(" "));

        return;
      }

      if (sub === CapSubcommand.Req) {
        if (!state.registered) state.negotiating = true;

        const next = requestCaps(state.caps, arg);

        if (next === null) {
          reply(CapSubcommand.Nak, arg);

          return;
        }

        state.caps.clear();

        for (const cap of next) state.caps.add(cap);

        reply(CapSubcommand.Ack, arg);

        return;
      }

      if (sub === CapSubcommand.End) {
        if (state.registered) return;

        state.negotiating = false;
        await ctx.register();

        return;
      }

      ctx.numeric(ERR.INVALIDCAPCMD, msg.params[0] ?? "", "Invalid CAP command");
    },
  },
];
