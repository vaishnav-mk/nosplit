import { ERR, RPL } from "@nosplit/protocol";

import type { Context } from "../../session/core/context.ts";
import { prefixes } from "../../session/output/render.ts";
import { UserMode } from "../../shared/irc/limits.ts";
import { RequestKind } from "../../wire/frames.ts";
import type { Profile } from "../../wire/queries.ts";
import type { Command } from "../command.ts";

// The 319 trailing param budget, like NAMES.
const CHANNELS_BYTES = 400;

// Channels the asker may see: +s and +p ones only when it is in them too.
function channelList(ctx: Context, profile: Profile): string[] {
  const lines: string[] = [];
  let line = "";

  for (const channel of profile.channels) {
    if (/[sp]/.test(channel.channelModes ?? "") && ctx.state.joined(channel.name) === undefined) continue;

    const entry = `${prefixes(ctx.view, channel.modes)}${channel.name}`;

    if (line !== "" && line.length + entry.length + 1 > CHANNELS_BYTES) {
      lines.push(line);
      line = "";
    }

    line = line === "" ? entry : `${line} ${entry}`;
  }

  return line === "" ? lines : [...lines, line];
}

function whoisReplies(ctx: Context, profile: Profile): void {
  const { user } = profile.owner;
  const { nick } = user;

  ctx.numeric(RPL.WHOISUSER, nick, user.user, user.host, "*", user.realname);

  for (const line of channelList(ctx, profile)) ctx.numeric(RPL.WHOISCHANNELS, nick, line);

  ctx.numeric(RPL.WHOISSERVER, nick, ctx.server.name, ctx.server.network);

  if (user.away !== undefined) ctx.numeric(RPL.AWAY, nick, user.away);

  if (user.modes?.includes(UserMode.Oper) === true) ctx.numeric(RPL.WHOISOPERATOR, nick, "is an IRC operator");

  if (user.account !== null) ctx.numeric(RPL.WHOISACCOUNT, nick, user.account, "is logged in as");

  if (user.secure === true) ctx.numeric(RPL.WHOISSECURE, nick, "is using a secure connection");

  // User modes, to the user itself and to operators (Ergo's choice; modern lists 379 without saying who).
  if (profile.owner.sid === ctx.state.sid || ctx.state.modes.includes(UserMode.Oper)) ctx.numeric(RPL.WHOISMODES, nick, `is using modes +${user.modes ?? ""}`);

  const idle = Math.max(0, Math.floor((Date.now() - profile.active) / 1000));

  ctx.numeric(RPL.WHOISIDLE, nick, String(idle), String(Math.floor(profile.signon / 1000)), "seconds idle, signon time");
}

export const commands: readonly Command[] = [
  {
    name: "WHOIS",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      // WHOIS <server> <nick> asks a specific server; there is only one.
      const nick = (msg.params[1] ?? msg.params[0] ?? "").split(",")[0] ?? "";
      const profile = await ctx.request(RequestKind.Profile, { name: nick });

      if (profile === null) ctx.numeric(ERR.NOSUCHNICK, nick, "No such nick/channel");
      else whoisReplies(ctx, profile);

      ctx.numeric(RPL.ENDOFWHOIS, profile?.owner.user.nick ?? nick, "End of /WHOIS list");
    },
  },
  {
    // https://modern.ircdocs.horse/#whowas-message: newest first, up to <count> (all when not positive).
    name: "WHOWAS",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const nick = (msg.params[0] ?? "").split(",")[0] ?? "";
      const count = Number.parseInt(msg.params[1] ?? "0", 10);
      const entries = await ctx.request(RequestKind.Whowas, { name: nick });

      if (entries.length === 0) ctx.numeric(ERR.WASNOSUCHNICK, nick, "There was no such nickname");

      for (const { user, at } of count > 0 ? entries.slice(0, count) : entries) {
        ctx.numeric(RPL.WHOWASUSER, user.nick, user.user, user.host, "*", user.realname);
        ctx.numeric(RPL.WHOISSERVER, user.nick, ctx.server.name, new Date(at).toUTCString());
      }

      ctx.numeric(RPL.ENDOFWHOWAS, nick, "End of WHOWAS");
    },
  },
];
