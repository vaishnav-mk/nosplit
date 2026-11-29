import { isValidNick, message } from "@nosplit/protocol";

import type { Context } from "../../session/core/context.ts";
import { checkLogin, loggedIn, MAX_PASSWORD, MIN_PASSWORD, registerNick, RegisterProblem } from "../../session/registration/login.ts";
import { NICKLEN } from "../../shared/irc/limits.ts";

// A built-in NickServ: PRIVMSG NickServ (hooked in commands/messaging/message.ts), NICKSERV and NS land here.
// Nothing sent to it is relayed or logged, so passwords stay in this session.
export const NICKSERV = "NickServ";

const HELP = [
  "NickServ registers your nickname as an account and logs you in to it.",
  "REGISTER <password>          register your current nickname",
  "IDENTIFY [account] <password>  log in (SASL PLAIN does the same at connect)",
];

const REGISTER_PROBLEMS = {
  [RegisterProblem.NeedNick]: "You need a nickname first.",
  [RegisterProblem.AlreadyAuthenticated]: "You are already logged in.",
  [RegisterProblem.WeakPassword]: `Passwords must be at least ${MIN_PASSWORD} bytes.`,
  [RegisterProblem.UnacceptablePassword]: `Passwords must be at most ${MAX_PASSWORD} bytes.`,
  [RegisterProblem.AccountExists]: "That nickname is already registered. IDENTIFY to log in.",
} as const;

export async function nickserv(ctx: Context, text: string): Promise<void> {
  const reply = (line: string) => ctx.send(message("NOTICE", [ctx.state.target, line], `${NICKSERV}!${NICKSERV}@${ctx.server.name}`));
  const [command = "", ...args] = text.trim().split(/\s+/);

  switch (command.toUpperCase()) {
    case "REGISTER": {
      const registered = await registerNick(ctx, args[0] ?? "");

      if (!registered.ok) {
        reply(args.length === 0 ? "Syntax: REGISTER <password>" : REGISTER_PROBLEMS[registered.problem]);

        return;
      }

      reply(`Account ${registered.account} registered.`);
      await loggedIn(ctx, registered.account);

      return;
    }

    case "IDENTIFY": {
      const [first = "", second] = args;
      const name = second === undefined ? (ctx.state.nick ?? "") : first;
      const password = second ?? first;
      const account = isValidNick(name, NICKLEN) && password !== "" ? await checkLogin(ctx, { name, password }) : null;

      if (account === null) {
        reply("Invalid account name or password.");

        return;
      }

      await loggedIn(ctx, account);
      reply(`You are now identified as ${account}.`);

      return;
    }

    default:
      for (const line of HELP) reply(line);
  }
}
