import { ERR, fold, RPL } from "@nosplit/protocol";

import type { Context } from "../session/context.ts";
import { prefixes } from "../session/render.ts";
import { isChannel } from "../session/renderers.ts";
import { lusers, motd } from "../session/welcome.ts";
import type { User } from "../wire/events.ts";
import type { Command } from "./command.ts";

function whoReply(ctx: Context, channel: string, user: User, modes: string): void {
  const flags = `H${prefixes(ctx.view, modes)}`;

  ctx.numeric(RPL.WHOREPLY, channel, user.user, user.host, ctx.server.name, user.nick, flags, `0 ${user.realname}`);
}

export const commands: readonly Command[] = [
  {
    name: "WHO",
    min: 0,
    registered: true,
    async handle(ctx, msg) {
      const mask = msg.params[0] ?? "*";

      if (isChannel(mask)) {
        const view = await ctx.request("channel", { name: mask });

        for (const member of view?.members ?? []) whoReply(ctx, view?.name ?? mask, member.user, member.modes);
      } else if (!mask.includes("*") && !mask.includes("?")) {
        const owner = await ctx.request("whois", { name: mask });

        if (owner !== null) whoReply(ctx, "*", owner.user, "");
      }

      ctx.numeric(RPL.ENDOFWHO, mask, "End of WHO list");
    },
  },
  {
    name: "WHOIS",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      // WHOIS <server> <nick> asks a specific server; there is only one.
      const nick = (msg.params[1] ?? msg.params[0] ?? "").split(",")[0] ?? "";
      const owner = await ctx.request("whois", { name: nick });

      if (owner === null) {
        ctx.numeric(ERR.NOSUCHNICK, nick, "No such nick/channel");
        ctx.numeric(RPL.ENDOFWHOIS, nick, "End of /WHOIS list");

        return;
      }

      const { user } = owner;

      ctx.numeric(RPL.WHOISUSER, user.nick, user.user, user.host, "*", user.realname);
      ctx.numeric(RPL.WHOISSERVER, user.nick, ctx.server.name, ctx.server.network);
      ctx.numeric(RPL.ENDOFWHOIS, user.nick, "End of /WHOIS list");
    },
  },
  { name: "LUSERS", min: 0, registered: true, handle: lusers },
  { name: "MOTD", min: 0, registered: true, handle: motd },
  {
    name: "LIST",
    min: 0,
    registered: true,
    async handle(ctx, msg) {
      const wanted = new Set((msg.params[0] ?? "").split(",").filter((name) => name !== "").map((name) => fold(name)));
      const entries = await ctx.request("list", {});

      ctx.numeric(RPL.LISTSTART, "Channel", "Users  Name");

      for (const entry of entries) {
        if (wanted.size === 0 || wanted.has(fold(entry.name))) ctx.numeric(RPL.LIST, entry.name, String(entry.users), entry.topic);
      }

      ctx.numeric(RPL.LISTEND, "End of /LIST");
    },
  },
];
