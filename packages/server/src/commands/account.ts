import { ERR, fold, message, RPL } from "@nosplit/protocol";

import type { Context } from "../session/context.ts";
import { checkLogin, loggedIn, registerNick } from "../session/login.ts";
import { MECHANISMS } from "../session/sasl.ts";
import { nickserv } from "../services/nickserv.ts";
import type { Command } from "./command.ts";

const PROBLEMS = {
  NEED_NICK: "You must choose a nickname first",
  ALREADY_AUTHENTICATED: "You are already logged in",
  WEAK_PASSWORD: "Passwords must be at least 8 bytes",
  UNACCEPTABLE_PASSWORD: "Passwords must be at most 300 bytes",
  ACCOUNT_EXISTS: "That account is already registered",
} as const;

// Standard replies: https://ircv3.net/specs/extensions/standard-replies
function fail(ctx: Context, command: string, code: string, ...params: readonly string[]): void {
  ctx.send(message("FAIL", [command, code, ...params], ctx.server.name));
}

async function authenticate(ctx: Context, param: string): Promise<void> {
  const step = ctx.state.auth.authenticate(param);

  switch (step.kind) {
    case "challenge":
      ctx.send(message("AUTHENTICATE", ["+"], ctx.server.name));

      return;
    case "more":
      return;
    case "unknown":
      ctx.numeric(RPL.SASLMECHS, MECHANISMS, "are available SASL mechanisms");
      ctx.numeric(ERR.SASLFAIL, "SASL authentication failed");

      return;
    case "toolong":
      ctx.numeric(ERR.SASLTOOLONG, "SASL message too long");

      return;
    case "aborted":
      ctx.numeric(ERR.SASLABORTED, "SASL authentication aborted");

      return;
    case "fail":
      ctx.numeric(ERR.SASLFAIL, "SASL authentication failed");

      return;
    case "plain": {
      const account = await checkLogin(ctx, step.credentials);

      if (account === null) {
        ctx.numeric(ERR.SASLFAIL, "SASL authentication failed");

        return;
      }

      await loggedIn(ctx, account);
      ctx.numeric(RPL.SASLSUCCESS, "SASL authentication successful");
    }
  }
}

// SASL (https://ircv3.net/specs/extensions/sasl-3.2), draft/account-registration and NickServ aliases.
export const commands: readonly Command[] = [
  { name: "AUTHENTICATE", min: 1, registered: false, handle: (ctx, msg) => authenticate(ctx, msg.params[0] ?? "") },
  {
    name: "REGISTER",
    min: 3,
    registered: false,
    async handle(ctx, msg) {
      // The email (second param) is ignored: we send no mail, so registration needs no verification.
      const [name = "", , password = ""] = msg.params;
      const { nick } = ctx.state;
      const account = name === "*" ? (nick ?? "*") : name;

      if (nick !== null && fold(account) !== fold(nick)) {
        fail(ctx, "REGISTER", "ACCOUNT_NAME_MUST_BE_NICK", account, "Your account name must be your nickname");

        return;
      }

      const registered = await registerNick(ctx, password);

      if (!registered.ok) {
        fail(ctx, "REGISTER", registered.problem, account, PROBLEMS[registered.problem]);

        return;
      }

      ctx.send(message("REGISTER", ["SUCCESS", registered.account, "Account created"], ctx.server.name));
      await loggedIn(ctx, registered.account);
    },
  },
  {
    name: "VERIFY",
    min: 2,
    registered: false,
    handle(ctx, msg) {
      const name = msg.params[0] ?? "*";
      const account = name === "*" ? (ctx.state.nick ?? "*") : name;

      if (ctx.state.account !== null) fail(ctx, "VERIFY", "ALREADY_AUTHENTICATED", account, PROBLEMS.ALREADY_AUTHENTICATED);
      else fail(ctx, "VERIFY", "INVALID_CODE", account, "No verification is pending: registration needs none");
    },
  },
  { name: "NICKSERV", min: 1, registered: true, handle: (ctx, msg) => nickserv(ctx, msg.params.join(" ")) },
  { name: "NS", min: 1, registered: true, handle: (ctx, msg) => nickserv(ctx, msg.params.join(" ")) },
];
