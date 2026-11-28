import { ERR, message } from "@nosplit/protocol";

import { capList, IMPLICIT_302, requestCaps } from "../session/caps.ts";
import type { Command } from "./command.ts";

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

      if (sub === "LS") {
        if (!state.registered) state.negotiating = true;

        if (Number(arg) >= 302) {
          state.capVersion = 302;

          for (const cap of IMPLICIT_302) state.caps.add(cap);
        }

        reply("LS", capList(state.capVersion));

        return;
      }

      if (sub === "LIST") {
        reply("LIST", [...state.caps].join(" "));

        return;
      }

      if (sub === "REQ") {
        if (!state.registered) state.negotiating = true;

        const next = requestCaps(state.caps, arg);

        if (next === null) {
          reply("NAK", arg);

          return;
        }

        state.caps.clear();

        for (const cap of next) state.caps.add(cap);

        reply("ACK", arg);

        return;
      }

      if (sub === "END") {
        if (state.registered) return;

        state.negotiating = false;
        await ctx.register();

        return;
      }

      ctx.numeric(ERR.INVALIDCAPCMD, msg.params[0] ?? "", "Invalid CAP command");
    },
  },
];
