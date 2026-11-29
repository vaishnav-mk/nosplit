import { RPL } from "@nosplit/protocol";

import type { Credentials } from "../../wire/accounts.ts";
import { RequestKind } from "../../wire/frames.ts";
import type { Context } from "../core/context.ts";

// Shared by SASL, REGISTER and NickServ. Passwords pass through here and are never logged.

// draft/account-registration limits, advertised in the cap value.
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 300;

export const RegisterProblem = {
  NeedNick: "NEED_NICK",
  AlreadyAuthenticated: "ALREADY_AUTHENTICATED",
  WeakPassword: "WEAK_PASSWORD",
  UnacceptablePassword: "UNACCEPTABLE_PASSWORD",
  AccountExists: "ACCOUNT_EXISTS",
} as const;

export type RegisterProblem = (typeof RegisterProblem)[keyof typeof RegisterProblem];

export type Registered = { readonly ok: true; readonly account: string } | { readonly ok: false; readonly problem: RegisterProblem };

const encoder = new TextEncoder();

// Tells the network the session's user changed: the nick owner (WHOIS) and every joined channel.
export async function refreshUser(ctx: Context): Promise<void> {
  const { user } = ctx.state;

  if (user !== null) await ctx.request(RequestKind.Account, { id: ctx.state.nextId("account"), user });
}

export async function loggedIn(ctx: Context, account: string): Promise<void> {
  const { state } = ctx;
  const changed = state.account !== account;

  state.account = account;
  ctx.numeric(RPL.LOGGEDIN, state.source, account, `You are now logged in as ${account}`);

  if (changed) await refreshUser(ctx);
}

// The account name on success. Null for wrong credentials, and for any attempt once this session failed too often.
export async function checkLogin(ctx: Context, credentials: Credentials): Promise<string | null> {
  const now = Date.now();
  const { auth } = ctx.state;

  if (auth.throttled(now)) return null;

  const outcome = await ctx.request(RequestKind.Login, credentials);

  if (outcome.ok) return outcome.account;

  auth.failed(now);

  return null;
}

// Registers an account named after the current nick. The caller confirms, then logs in with loggedIn.
export async function registerNick(ctx: Context, password: string): Promise<Registered> {
  const { nick, account } = ctx.state;

  if (nick === null) return { ok: false, problem: RegisterProblem.NeedNick };

  if (account !== null) return { ok: false, problem: RegisterProblem.AlreadyAuthenticated };

  const bytes = encoder.encode(password).length;

  if (bytes < MIN_PASSWORD) return { ok: false, problem: RegisterProblem.WeakPassword };

  if (bytes > MAX_PASSWORD) return { ok: false, problem: RegisterProblem.UnacceptablePassword };

  const outcome = await ctx.request(RequestKind.Register, { name: nick, password });

  return outcome.ok ? outcome : { ok: false, problem: RegisterProblem.AccountExists };
}
