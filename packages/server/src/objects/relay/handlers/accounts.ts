import { fold } from "@nosplit/protocol";

import type { RequestKind } from "../../../wire/frames.ts";
import { OpKind } from "../../../wire/ops.ts";
import { checkOper } from "../../account/opers.ts";
import type { Handlers } from "./handlers.ts";

type AccountKind =
  | typeof RequestKind.Register
  | typeof RequestKind.Login
  | typeof RequestKind.Oper
  | typeof RequestKind.Account
  | typeof RequestKind.Kill
  | typeof RequestKind.Wallops;

// Relay handlers for accounts, operators, KILL and WALLOPS; spread into HANDLERS.
export const ACCOUNT_HANDLERS: Pick<Handlers, AccountKind> = {
  register: (core, _sid, { name, password }) => core.bindings.ACCOUNT.getByName(fold(name)).register(name, password),
  login: (core, _sid, { name, password }) => core.bindings.ACCOUNT.getByName(fold(name)).login(password),
  oper: async (core, _sid, { name, password }) => ({ ok: await checkOper(core.bindings.NOSPLIT_OPERS ?? "", name, password) }),
  async account(core, sid, { id, user }) {
    const ops = core.links.channelsOf(sid).map((channel) => core.links.op(channel, sid, { kind: OpKind.Account, id, user }));

    // WHOIS 330 and 313 read the account and modes from the nick owner's user.
    await Promise.allSettled([core.nick(user.nick).update(sid, { user }), ...ops]);

    return { ok: true };
  },
  async kill(core, _sid, { nick, event }) {
    const owner = await core.nick(nick).owner();

    if (owner === null) return { ok: false };

    const delivered = owner.relay === core.name ? core.deliverTo(owner.sid, event) : await core.relays.getByName(owner.relay).deliverTo(owner.sid, event);

    return { ok: delivered };
  },
  async wallops(core, _sid, { event }) {
    const relays = new Set([core.name, ...(await core.bindings.POOL.getByName("pool").relays())]);

    await Promise.allSettled([...relays].map((name) => (name === core.name ? core.broadcast(event) : core.relays.getByName(name).broadcast(event))));

    return { ok: true };
  },
};
