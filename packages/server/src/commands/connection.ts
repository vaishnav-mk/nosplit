import { ERR, isValidNick, message } from "@nosplit/protocol";

import { NICKLEN, REALNAMELEN, USERLEN } from "../shared/limits.ts";
import type { Command } from "./command.ts";

// Idents go into every source mask, so keep them to characters no client parses specially.
const IDENT_UNSAFE = /[^A-Za-z0-9._-]/g;

export const commands: readonly Command[] = [
  {
    name: "NICK",
    min: 0,
    registered: false,
    async handle(ctx, msg) {
      const nick = msg.params[0] ?? "";
      const { state } = ctx;

      if (nick === "") {
        ctx.numeric(ERR.NONICKNAMEGIVEN, "No nickname given");

        return;
      }

      if (!isValidNick(nick, NICKLEN)) {
        ctx.numeric(ERR.ERRONEUSNICKNAME, nick, "Erroneous nickname");

        return;
      }

      if (nick === state.nick) return;

      const id = state.nextId("nick");
      const before = state.user;
      const claimed = await ctx.request("nick", { id, user: state.withNick(nick), old: state.nick });

      if (!claimed.ok) {
        ctx.numeric(ERR.NICKNAMEINUSE, nick, "Nickname is already in use");

        return;
      }

      state.nick = nick;

      if (state.registered && before !== null) {
        ctx.deliver({ kind: "nick", id, at: Date.now(), sid: state.sid, from: before, nick });

        return;
      }

      await ctx.register();
    },
  },
  {
    name: "USER",
    min: 4,
    registered: false,
    async handle(ctx, msg) {
      const { state } = ctx;

      if (state.registered || state.username !== null) {
        ctx.numeric(ERR.ALREADYREGISTERED, "You may not reregister");

        return;
      }

      const ident = (msg.params[0] ?? "").replace(IDENT_UNSAFE, "").slice(0, USERLEN - 1);

      state.username = `~${ident === "" ? "user" : ident}`;
      state.realname = (msg.params[3] ?? "").slice(0, REALNAMELEN);
      await ctx.register();
    },
  },
  {
    // Accepted and ignored until accounts exist; after registration it is an error like USER.
    name: "PASS",
    min: 1,
    registered: false,
    handle(ctx) {
      if (ctx.state.registered) ctx.numeric(ERR.ALREADYREGISTERED, "You may not reregister");
    },
  },
  {
    name: "PING",
    min: 1,
    registered: false,
    handle(ctx, msg) {
      ctx.send(message("PONG", [ctx.server.name, msg.params[0] ?? ""], ctx.server.name));
    },
  },
  {
    name: "PONG",
    min: 0,
    registered: false,
    handle() {
      // Any line resets the idle timer; nothing else to do.
    },
  },
  {
    name: "QUIT",
    min: 0,
    registered: false,
    async handle(ctx, msg) {
      const reason = msg.params[0];

      await ctx.quit(reason === undefined || reason === "" ? "Client Quit" : `Quit: ${reason}`);
    },
  },
];
