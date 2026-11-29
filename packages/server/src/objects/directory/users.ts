import { fold } from "@nosplit/protocol";
import type { DurableMigrations } from "durability";

import { UserMode } from "../../shared/irc/limits.ts";
import { decodeJson, Invalid } from "../../shared/decode.ts";
import type { NickOwner } from "../../wire/frames.ts";
import { NickOwnerSchema } from "../../wire/queries.ts";
import type { Lusers, UserCounts } from "../../wire/queries.ts";
import { matchesWho } from "./match.ts";
import type { IndexRow } from "./sweep.ts";

// One row per held nick, in the user shard named by shards.ts.
export const USERS_MIGRATIONS: DurableMigrations = [
  {
    name: "0002_users",
    up: "CREATE TABLE users (folded TEXT PRIMARY KEY, sid TEXT NOT NULL, owner TEXT NOT NULL, registered INTEGER NOT NULL, invisible INTEGER NOT NULL, oper INTEGER NOT NULL);",
    down: "DROP TABLE users;",
  },
  {
    name: "0003_stats",
    up: "CREATE TABLE stats (key TEXT PRIMARY KEY, value INTEGER NOT NULL);",
    down: "DROP TABLE stats;",
  },
];

// WHO * on a big network stops here.
const WHO_LIMIT = 500;

type Count = { n: number };

function count(sql: SqlStorage, where: string): number {
  // DISTINCT sid: during a nick change both nicks briefly point at the same session.
  return sql.exec<Count>(`SELECT count(DISTINCT sid) AS n FROM users WHERE ${where}`).one().n;
}

export function putUser(sql: SqlStorage, owner: NickOwner): void {
  const modes = owner.user.modes ?? "";

  sql.exec(
    "INSERT OR REPLACE INTO users (folded, sid, owner, registered, invisible, oper) VALUES (?, ?, ?, ?, ?, ?)",
    fold(owner.user.nick),
    owner.sid,
    JSON.stringify(owner),
    owner.registered === true ? 1 : 0,
    modes.includes(UserMode.Invisible) ? 1 : 0,
    modes.includes(UserMode.Oper) ? 1 : 0,
  );
}

export function dropUser(sql: SqlStorage, nick: string, sid: string): void {
  sql.exec("DELETE FROM users WHERE folded = ? AND sid = ?", fold(nick), sid);
}

export function clearUser(sql: SqlStorage, folded: string): void {
  sql.exec("DELETE FROM users WHERE folded = ?", folded);
}

// Every row with its session's relay, for the sweep.
export function indexRows(sql: SqlStorage): IndexRow[] {
  // json_extract is null for an owner without a relay; such a row stays out of the sweep.
  return sql.exec<{ folded: string; sid: string; relay: string }>("SELECT folded, sid, json_extract(owner, '$.relay') AS relay FROM users WHERE json_type(owner, '$.relay') = 'text'").toArray();
}

export function whoUsers(sql: SqlStorage, mask: string): NickOwner[] {
  const bySid = new Map<string, NickOwner>();

  for (const row of sql.exec<{ folded: string; owner: string }>("SELECT folded, owner FROM users WHERE registered = 1")) {
    // A row other code wrote that fails its schema is skipped, never deleted.
    const owner = decodeJson(NickOwnerSchema, row.owner, Invalid.Row, { nick: row.folded });

    if (owner !== null && matchesWho(mask, owner.user)) bySid.set(owner.sid, owner);

    if (bySid.size >= WHO_LIMIT) break;
  }

  return [...bySid.values()];
}

export function userCounts(sql: SqlStorage): UserCounts {
  return {
    users: count(sql, "registered = 1"),
    invisible: count(sql, "registered = 1 AND invisible = 1"),
    unregistered: count(sql, "registered = 0 AND sid NOT IN (SELECT sid FROM users WHERE registered = 1)"),
    opers: count(sql, "registered = 1 AND oper = 1"),
  };
}

// The highest user count LUSERS has seen, raised to `users` if that is higher.
export function peak(sql: SqlStorage, users: number): number {
  sql.exec("INSERT INTO stats (key, value) VALUES ('max', ?) ON CONFLICT (key) DO UPDATE SET value = max(value, excluded.value)", users);

  return sql.exec<{ value: number }>("SELECT value FROM stats WHERE key = 'max'").one().value;
}

// Before the shards: the singleton's own table. Kept for relays still on that code during a deploy.
export function lusers(sql: SqlStorage, channels: number): Lusers {
  const users = count(sql, "registered = 1");
  const max = sql.exec<{ value: number }>("SELECT value FROM stats WHERE key = 'max'").toArray()[0]?.value ?? users;

  return {
    users,
    invisible: count(sql, "registered = 1 AND invisible = 1"),
    unregistered: count(sql, "registered = 0 AND sid NOT IN (SELECT sid FROM users WHERE registered = 1)"),
    opers: count(sql, "registered = 1 AND oper = 1"),
    channels,
    max: Math.max(max, users),
  };
}
