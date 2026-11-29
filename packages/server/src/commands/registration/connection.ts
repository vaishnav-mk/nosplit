import { assert, ERR, fold, isValidNick, message } from "@nosplit/protocol";

import { NICKLEN, REALNAMELEN, USERLEN } from "../../shared/irc/limits.ts";
import { EventKind } from "../../wire/events.ts";
import { RequestKind } from "../../wire/frames.ts";
import type { Command } from "../command.ts";

// Idents go into every source mask, so keep them to characters no client parses specially.
const IDENT_UNSAFE = /[^A-Za-z0-9._-]/g;
const GHOST_WAIT_MS = 500;

// Service names, folded; Ergo refuses the same set with 432. NickServ is built in (nickserv.ts).
const RESERVED = new Set(["chanserv", "nickserv", "hostserv", "histserv", "operserv", "memoserv", "botserv", "global"]);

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

      if (!isValidNick(nick, NICKLEN) || RESERVED.has(fold(nick))) {
        ctx.numeric(ERR.ERRONEUSNICKNAME, nick, "Erroneous nickname");

        return;
      }

      if (nick === state.nick) return;

      const id = state.nextId("nick");
      const before = state.user;
      const claim = { id, user: state.withNick(nick), old: state.nick };
      let claimed = await ctx.request(RequestKind.Nick, claim);

      // A client that just dropped holds its nick until its quit lands (~150 ms measured); a reconnecting client
      // racing its own ghost gets one more try before 433.
      if (!claimed.ok && !state.registered) {
        await new Promise((resolve) => setTimeout(resolve, GHOST_WAIT_MS));
        claimed = await ctx.request(RequestKind.Nick, claim);
      }

      if (!claimed.ok) {
        ctx.numeric(ERR.NICKNAMEINUSE, nick, "Nickname is already in use");

        return;
      }

      state.nick = nick;

      if (state.registered) {
        assert(before !== null, "a registered session had a nick before NICK");
        ctx.deliver({ kind: EventKind.Nick, id, at: Date.now(), sid: state.sid, from: before, nick });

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

      const [username = "", , , realname = ""] = msg.params;

      // https://modern.ircdocs.horse/#user-message: an empty username or realname is a missing one.
      if (username === "" || realname === "") {
        ctx.numeric(ERR.NEEDMOREPARAMS, "USER", "Not enough parameters");

        return;
      }

      const ident = username.replace(IDENT_UNSAFE, "").slice(0, USERLEN - 1);

      state.username = `~${ident === "" ? "user" : ident}`;
      state.realname = realname.slice(0, REALNAMELEN);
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

      await ctx.quit(reason === undefined || reason === "" ? "Quit" : `Quit: ${reason}`);
    },
  },
];
