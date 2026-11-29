import { ERR, message, RPL } from "@nosplit/protocol";

import type { Context } from "../../session/core/context.ts";
import { refreshUser } from "../../session/registration/login.ts";
import { UserMode } from "../../shared/irc/limits.ts";
import { EventKind } from "../../wire/events.ts";
import { RequestKind } from "../../wire/frames.ts";
import type { Command } from "../command.ts";

function isOper(ctx: Context): boolean {
  if (ctx.state.modes.includes(UserMode.Oper)) return true;

  ctx.numeric(ERR.NOPRIVILEGES, "Permission Denied- You're not an IRC operator");

  return false;
}

// https://modern.ircdocs.horse/#oper-message, #kill-message, #wallops-message
export const commands: readonly Command[] = [
  {
    name: "OPER",
    min: 2,
    registered: true,
    async handle(ctx, msg) {
      const [name = "", password = ""] = msg.params;
      const { state } = ctx;
      const now = Date.now();
      const ok = !state.auth.throttled(now) && (await ctx.request(RequestKind.Oper, { name, password })).ok;

      // One reply for a wrong password and an unknown operator, so names can't be probed.
      if (!ok) {
        state.auth.failed(now);
        ctx.numeric(ERR.PASSWDMISMATCH, "Password incorrect");

        return;
      }

      ctx.numeric(RPL.YOUREOPER, "You are now an IRC operator");

      if (state.modes.includes(UserMode.Oper)) return;

      state.modes = [...state.modes, UserMode.Oper].sort().join("");
      ctx.send(message("MODE", [state.target, "+o"], ctx.server.name));
      await refreshUser(ctx);
    },
  },
  {
    name: "KILL",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const [nick = "", comment] = msg.params;
      const from = ctx.state.user;

      if (!isOper(ctx) || from === null) return;

      const reason = comment === undefined || comment === "" ? "Killed" : comment;
      const event = { kind: EventKind.Kill, id: ctx.state.nextId("kill"), at: Date.now(), sid: ctx.state.sid, from, reason } as const;
      const killed = await ctx.request(RequestKind.Kill, { nick, event });

      if (!killed.ok) ctx.numeric(ERR.NOSUCHNICK, nick, "No such nick/channel");
    },
  },
  {
    name: "WALLOPS",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const from = ctx.state.user;

      if (!isOper(ctx) || from === null) return;

      const event = { kind: EventKind.Wallops, id: ctx.state.nextId("wallops"), at: Date.now(), sid: ctx.state.sid, from, text: msg.params[0] ?? "" } as const;

      await ctx.request(RequestKind.Wallops, { event });
    },
  },
];
