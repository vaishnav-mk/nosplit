import { isupportLines, RPL } from "@nosplit/protocol";

import { CHANNEL_MODES, isupportTokens, USER_MODES } from "../../shared/irc/limits.ts";
import { RequestKind } from "../../wire/frames.ts";
import type { Lusers } from "../../wire/queries.ts";
import type { Context } from "../core/context.ts";

const MOTD = [
  "nosplit: IRC on Durable Objects.",
  "One logical server, no server links, so nothing can split.",
];

export function motd(ctx: Context): void {
  ctx.numeric(RPL.MOTDSTART, `- ${ctx.server.name} Message of the day - `);

  for (const line of MOTD) ctx.numeric(RPL.MOTD, `- ${line}`);

  ctx.numeric(RPL.ENDOFMOTD, "End of /MOTD command.");
}

const sorted = (modes: string): string => [...modes].sort().join("");
const { lists, always, onSet, flags, prefixes } = CHANNEL_MODES;

// 004: user modes, channel modes, and the channel modes that take a parameter.
export const MYINFO_MODES = [sorted(USER_MODES), sorted(lists + always + onSet + flags + prefixes), sorted(lists + always + onSet + prefixes)];

export function isupport(ctx: Context): void {
  for (const tokens of isupportLines(isupportTokens(ctx.server.network))) {
    ctx.numeric(RPL.ISUPPORT, ...tokens, "are supported by this server");
  }
}

const UNKNOWN: Lusers = { users: 1, invisible: 0, unregistered: 0, opers: 0, channels: 0, max: 1 };

// Counts come from Directory's user index, so they are exact rather than aged load reports.
// One logical server: local and global are the same numbers. cached: the welcome burst, which may be 2 s old.
async function sendLusers(ctx: Context, cached: boolean): Promise<void> {
  const { users, invisible, unregistered, opers, channels, max } = await ctx.request(RequestKind.Lusers, { cached }).catch(() => UNKNOWN);

  ctx.numeric(RPL.LUSERCLIENT, `There are ${users - invisible} users and ${invisible} invisible on 1 servers`);
  ctx.numeric(RPL.LUSEROP, String(opers), "operator(s) online");
  ctx.numeric(RPL.LUSERUNKNOWN, String(unregistered), "unknown connection(s)");
  ctx.numeric(RPL.LUSERCHANNELS, String(channels), "channels formed");
  ctx.numeric(RPL.LUSERME, `I have ${users} clients and 0 servers`);
  ctx.numeric(RPL.LOCALUSERS, String(users), String(max), `Current local users ${users}, max ${max}`);
  ctx.numeric(RPL.GLOBALUSERS, String(users), String(max), `Current global users ${users}, max ${max}`);
}

export function lusers(ctx: Context): Promise<void> {
  return sendLusers(ctx, false);
}

export async function welcome(ctx: Context): Promise<void> {
  const { server, state } = ctx;
  const { user } = state;

  ctx.numeric(RPL.WELCOME, `Welcome to the ${server.network} IRC Network ${state.source}`);
  ctx.numeric(RPL.YOURHOST, `Your host is ${server.name}, running version ${server.version}`);
  ctx.numeric(RPL.CREATED, `This server was created ${server.created}`);
  ctx.numeric(RPL.MYINFO, server.name, server.version, ...MYINFO_MODES);
  isupport(ctx);

  // From here WHO masks and LUSERS count this user.
  if (user !== null) await ctx.request(RequestKind.Registered, { user }).catch(() => undefined);

  await sendLusers(ctx, true);
  motd(ctx);
}
