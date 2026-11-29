import { RPL } from "@nosplit/protocol";

import type { Context } from "../../session/core/context.ts";
import { lusers, motd } from "../../session/registration/welcome.ts";
import { UserMode } from "../../shared/irc/limits.ts";
import { RequestKind, type NickOwner } from "../../wire/frames.ts";
import type { Command } from "../command.ts";
import { listFilter } from "./elist.ts";

const USERHOST_MAX = 5;

// RFC 2812 RPL_ISON; @nosplit/protocol's RPL table doesn't list it.
const RPL_ISON = "303";

function owners(ctx: Context, nicks: readonly string[]): Promise<(NickOwner | null)[]> {
  return Promise.all(nicks.map((name) => ctx.request(RequestKind.Whois, { name })));
}

export const commands: readonly Command[] = [
  { name: "LUSERS", min: 0, registered: true, handle: lusers },
  { name: "MOTD", min: 0, registered: true, handle: motd },
  {
    name: "LIST",
    min: 0,
    registered: true,
    async handle(ctx, msg) {
      const matches = listFilter(msg.params[0] ?? "");
      const entries = await ctx.request(RequestKind.List, {});

      ctx.numeric(RPL.LISTSTART, "Channel", "Users  Name");

      for (const entry of entries) {
        // Secret channels are listed only to their members.
        if (entry.secret === true && ctx.state.joined(entry.name) === undefined) continue;

        if (matches(entry)) ctx.numeric(RPL.LIST, entry.name, String(entry.users), entry.topic);
      }

      ctx.numeric(RPL.LISTEND, "End of /LIST");
    },
  },
  {
    // https://modern.ircdocs.horse/#userhost-message: nick[*]=[+-]user@host, * for operators, - for away.
    name: "USERHOST",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const found = await owners(ctx, msg.params.slice(0, USERHOST_MAX));

      const replies = found.flatMap((owner) => {
        if (owner === null) return [];

        const { user } = owner;

        return [`${user.nick}${user.modes?.includes(UserMode.Oper) === true ? "*" : ""}=${user.away === undefined ? "+" : "-"}${user.user}@${user.host}`];
      });

      ctx.numeric(RPL.USERHOST, replies.join(" "));
    },
  },
  {
    name: "ISON",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      // Some clients send the nicks as one trailing parameter.
      const nicks = msg.params.flatMap((param) => param.split(" ")).filter((nick) => nick !== "");
      const found = await owners(ctx, nicks);

      ctx.numeric(RPL_ISON, found.flatMap((owner) => (owner === null ? [] : [owner.user.nick])).join(" "));
    },
  },
];
