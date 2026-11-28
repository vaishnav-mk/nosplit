import { DurableObject } from "cloudflare:workers";

import { log } from "../../shared/log.ts";
import type { AccountOutcome } from "../../wire/accounts.ts";
import { login, registerAccount } from "./records.ts";

// One registered account, named by the folded account name. Never logs or returns a password.
export class Account extends DurableObject<Env> {
  async register(name: string, password: string): Promise<AccountOutcome> {
    const result = await registerAccount(this.ctx.storage.kv, name, password, Date.now());

    if (result.ok) log("account_registered", { account: name });

    return result;
  }

  async login(password: string): Promise<AccountOutcome> {
    const result = await login(this.ctx.storage.kv, password, Date.now());

    if (!result.ok) log("account_login_failed", { account: this.ctx.id.name ?? "" });

    return result;
  }
}
