import { RPL } from "@nosplit/protocol";

import { isMask } from "../objects/directory/match.ts";
import { visibleMembers } from "../shared/auditorium.ts";
import type { Context } from "../session/context.ts";
import { hidden } from "../session/render.ts";
import { isChannel } from "../session/renderers.ts";
import type { Command } from "./command.ts";
import { parseWhoOptions, whoFlags, whoxParams, type WhoRow } from "./whox.ts";

// Members of a channel; +i members only when the asker is in it too.
async function channelRows(ctx: Context, name: string): Promise<WhoRow[]> {
  const view = await ctx.request("channel", { name });

  const inside = ctx.state.joined(name) !== undefined;

  if (view === null || (hidden(view) && !inside)) return [];

  return visibleMembers(view.members, view.modes, ctx.state.sid)
    .filter((member) => inside || member.user.modes?.includes("i") !== true)
    .map((member) => ({ channel: view.name, user: member.user, modes: member.modes }));
}

async function rows(ctx: Context, mask: string): Promise<WhoRow[]> {
  if (isChannel(mask)) return channelRows(ctx, mask);

  // A plain nick shows that user even when +i (https://modern.ircdocs.horse/#who-message).
  const owners = isMask(mask) ? await ctx.request("who", { mask }) : [await ctx.request("whois", { name: mask })];

  return owners.flatMap((owner) => (owner === null ? [] : [{ channel: "*", user: owner.user, modes: "" }]));
}

export const commands: readonly Command[] = [
  {
    name: "WHO",
    min: 0,
    registered: true,
    async handle(ctx, msg) {
      const [mask = "*", param = ""] = msg.params;
      const options = parseWhoOptions(param);

      for (const row of await rows(ctx, mask)) {
        if (options.opers && row.user.modes?.includes("o") !== true) continue;

        if (options.fields !== null) {
          ctx.numeric(RPL.WHOSPCRPL, ...whoxParams(ctx.view, row, options));
          continue;
        }

        const { user } = row;

        ctx.numeric(RPL.WHOREPLY, row.channel, user.user, user.host, ctx.server.name, user.nick, whoFlags(ctx.view, row), `0 ${user.realname}`);
      }

      ctx.numeric(RPL.ENDOFWHO, mask, "End of WHO list");
    },
  },
];
