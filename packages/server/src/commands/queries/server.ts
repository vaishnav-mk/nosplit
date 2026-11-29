import { ERR, matchMask, RPL } from "@nosplit/protocol";

import type { Context } from "../../session/core/context.ts";
import { isupport } from "../../session/registration/welcome.ts";
import { RequestKind } from "../../wire/frames.ts";
import type { Command } from "../command.ts";
import { COMMANDS } from "../registry.ts";

const INFO = [
  "nosplit: IRC on Cloudflare Durable Objects.",
  "One logical server, no server links, so nothing can split.",
  "Sessions run in Workers; relays, channels and nicks are Durable Objects.",
];

// HELP points at the spec section for each command we implement.
function help(ctx: Context, subject: string): void {
  if (subject === "*") {
    const names = [...COMMANDS.keys()].toSorted().join(" ");

    ctx.numeric(RPL.HELPSTART, "*", "** Help System **");
    ctx.numeric(RPL.HELPTXT, "*", `Commands: ${names}`);
    ctx.numeric(RPL.HELPTXT, "*", "HELP <command> for details.");
    ctx.numeric(RPL.ENDOFHELP, "*", "End of /HELP");

    return;
  }

  if (!COMMANDS.has(subject)) {
    ctx.numeric(ERR.HELPNOTFOUND, subject, "No help available on this topic");

    return;
  }

  ctx.numeric(RPL.HELPSTART, subject, `** Help for ${subject} **`);
  ctx.numeric(RPL.HELPTXT, subject, `See https://modern.ircdocs.horse/#${subject.toLowerCase()}-message`);
  ctx.numeric(RPL.ENDOFHELP, subject, "End of /HELP");
}

// VERSION, TIME, ADMIN, LINKS and HELP ignore their optional <server> target: there is one server.
export const commands: readonly Command[] = [
  {
    name: "VERSION",
    min: 0,
    registered: true,
    handle(ctx) {
      ctx.numeric(RPL.VERSION, ctx.server.version, ctx.server.name, "IRC on Durable Objects");
      isupport(ctx);
    },
  },
  {
    name: "TIME",
    min: 0,
    registered: true,
    handle(ctx) {
      ctx.numeric(RPL.TIME, ctx.server.name, new Date().toUTCString());
    },
  },
  {
    name: "ADMIN",
    min: 0,
    registered: true,
    handle(ctx) {
      ctx.numeric(RPL.ADMINME, ctx.server.name, "Administrative info");
      ctx.numeric(RPL.ADMINLOC1, `${ctx.server.network} runs on Cloudflare Workers`);
      ctx.numeric(RPL.ADMINLOC2, "Every region, one logical server");
      ctx.numeric(RPL.ADMINEMAIL, "No admin email configured");
    },
  },
  {
    // The target may be our name, a mask matching it, or a nick on it (RFC 2812 3.4.10).
    name: "INFO",
    min: 0,
    registered: true,
    async handle(ctx, msg) {
      const target = msg.params[0];

      if (target !== undefined && !matchMask(target, ctx.server.name) && (await ctx.request(RequestKind.Whois, { name: target })) === null) {
        ctx.numeric(ERR.NOSUCHSERVER, target, "No such server");

        return;
      }

      for (const line of INFO) ctx.numeric(RPL.INFO, line);

      ctx.numeric(RPL.ENDOFINFO, "End of INFO list");
    },
  },
  {
    // No server links to show.
    name: "LINKS",
    min: 0,
    registered: true,
    handle(ctx) {
      ctx.numeric(RPL.ENDOFLINKS, "*", "End of /LINKS list");
    },
  },
  { name: "HELP", min: 0, registered: true, handle: (ctx, msg) => help(ctx, (msg.params[0] ?? "*").toUpperCase()) },
  { name: "HELPOP", min: 0, registered: true, handle: (ctx, msg) => help(ctx, (msg.params[0] ?? "*").toUpperCase()) },
];
