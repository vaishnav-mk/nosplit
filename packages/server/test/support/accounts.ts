import { fold } from "@nosplit/protocol";

import { checkOper } from "../../src/objects/account/opers.ts";
import { hashPassword } from "../../src/objects/account/password.ts";
import { login, registerAccount, type AccountStorage } from "../../src/objects/account/records.ts";
import type { LinkEvents } from "../../src/session/uplink/link.ts";
import type { NickOwner, ReplyOf, RequestKind, RequestOf } from "../../src/wire/frames.ts";
import type { ChannelOp, OpReply } from "../../src/wire/ops.ts";

// What the account stand-ins need from TestNetwork.
export interface AccountNetwork {
  readonly owners: Map<string, NickOwner>;
  readonly links: ReadonlyMap<string, LinkEvents>;
  channelsOf(sid: string): readonly string[];
  op(channel: string, sid: string, op: ChannelOp): OpReply;
}

type Handler<K extends RequestKind> = (sid: string, body: RequestOf<K>) => Promise<ReplyOf<K>> | ReplyOf<K>;

type AccountKind = "register" | "login" | "oper" | "account" | "kill" | "wallops";

export type AccountHandlers = { readonly [K in AccountKind]: Handler<K> };

// The test network's NOSPLIT_OPERS: operator "operuser", password "operpassword", as irctest expects.
const OPERS = hashPassword("operpassword").then((hash) => `operuser:${hash}`);

// A Map behind the AccountStorage slice of SyncKvStorage.
export function memoryStorage(): AccountStorage {
  const values = new Map<string, unknown>();

  return {
    get<T>(key: string): T | undefined {
      // SAFETY: each key holds one type, written by put<T> with the same T in records.ts.
      return values.get(key) as T | undefined;
    },
    put: values.set.bind(values),
    delete: values.delete.bind(values),
  };
}

// Real account records (real PBKDF2) per folded name; events go straight to the target links.
export function accountHandlers(network: AccountNetwork): AccountHandlers {
  const accounts = new Map<string, AccountStorage>();

  const storage = (name: string) => {
    const found = accounts.get(fold(name)) ?? memoryStorage();

    accounts.set(fold(name), found);

    return found;
  };

  return {
    register: (_sid, { name, password }) => registerAccount(storage(name), name, password, Date.now()),
    login: (_sid, { name, password }) => login(storage(name), password, Date.now()),
    oper: async (_sid, { name, password }) => ({ ok: await checkOper(await OPERS, name, password) }),
    account: (sid, { id, user }) => {
      for (const [key, owner] of network.owners) if (owner.sid === sid) network.owners.set(key, { ...owner, user });

      for (const name of network.channelsOf(sid)) network.op(name, sid, { kind: "account", id, user });

      return { ok: true };
    },
    kill: (_sid, { nick, event }) => {
      const owner = network.owners.get(fold(nick));

      if (owner === undefined) return { ok: false };

      network.links.get(owner.sid)?.event({ t: "event", channel: null, seq: 0, event });

      return { ok: true };
    },
    wallops: (_sid, { event }) => {
      for (const link of network.links.values()) link.event({ t: "event", channel: null, seq: 0, event });

      return { ok: true };
    },
  };
}
