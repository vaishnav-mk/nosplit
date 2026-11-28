import { isupportLines, RPL } from "@nosplit/protocol";

import { isupportTokens } from "../shared/limits.ts";
import type { Context } from "./context.ts";

const MOTD = [
  "nosplit: IRC on Durable Objects.",
  "One logical server, no server links, so nothing can split.",
];

export function motd(ctx: Context): void {
  ctx.numeric(RPL.MOTDSTART, `- ${ctx.server.name} Message of the day - `);

  for (const line of MOTD) ctx.numeric(RPL.MOTD, `- ${line}`);

  ctx.numeric(RPL.ENDOFMOTD, "End of /MOTD command.");
}

export async function lusers(ctx: Context): Promise<void> {
  const { users, channels } = await ctx.request("counts", {}).catch(() => ({ users: 1, channels: 0 }));

  ctx.numeric(RPL.LUSERCLIENT, `There are ${users} users and 0 invisible on 1 servers`);
  ctx.numeric(RPL.LUSEROP, "0", "operator(s) online");
  ctx.numeric(RPL.LUSERUNKNOWN, "0", "unknown connection(s)");
  ctx.numeric(RPL.LUSERCHANNELS, String(channels), "channels formed");
  ctx.numeric(RPL.LUSERME, `I have ${users} clients and 0 servers`);
  ctx.numeric(RPL.LOCALUSERS, String(users), String(users), `Current local users ${users}, max ${users}`);
  ctx.numeric(RPL.GLOBALUSERS, String(users), String(users), `Current global users ${users}, max ${users}`);
}

export async function welcome(ctx: Context): Promise<void> {
  const { server, state } = ctx;

  ctx.numeric(RPL.WELCOME, `Welcome to the ${server.network} IRC Network ${state.source}`);
  ctx.numeric(RPL.YOURHOST, `Your host is ${server.name}, running version ${server.version}`);
  ctx.numeric(RPL.CREATED, `This server was created ${server.created}`);
  ctx.numeric(RPL.MYINFO, server.name, server.version, "i", "biklmnostv", "bklov");

  for (const tokens of isupportLines(isupportTokens(server.network))) {
    ctx.numeric(RPL.ISUPPORT, ...tokens, "are supported by this server");
  }

  await lusers(ctx);
  motd(ctx);
}
