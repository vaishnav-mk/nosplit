import { fold } from "@nosplit/protocol";
import { DurableObject } from "cloudflare:workers";
import { migrate, type DurableMigrations } from "durability";

import type { ListEntry, NickOwner } from "../../wire/frames.ts";
import type { Lusers, LusersSummary, UserCounts } from "../../wire/queries.ts";
import { dropUser, lusers, peak, putUser, userCounts, USERS_MIGRATIONS, whoUsers } from "./users.ts";

const MIGRATIONS: DurableMigrations = [
  {
    name: "0001_channels",
    up: "CREATE TABLE channels (folded TEXT PRIMARY KEY, name TEXT NOT NULL, users INTEGER NOT NULL, topic TEXT NOT NULL);",
    down: "DROP TABLE channels;",
  },
  ...USERS_MIGRATIONS,
  {
    name: "0004_secret",
    up: "ALTER TABLE channels ADD COLUMN secret INTEGER NOT NULL DEFAULT 0;",
    down: "ALTER TABLE channels DROP COLUMN secret;",
  },
];

type Row = { name: string; users: number; topic: string; secret: number };

// Named "directory": the channel list for LIST, fed by channels, and the LUSERS peak.
// Named "users:<n>" (shards.ts): one shard of the user index for WHO masks and LUSERS, fed by Nick objects.
export class Directory extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    migrate(ctx.storage, MIGRATIONS);
  }

  update(entry: ListEntry): void {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO channels (folded, name, users, topic, secret) VALUES (?, ?, ?, ?, ?)",
      fold(entry.name),
      entry.name,
      entry.users,
      entry.topic,
      entry.secret === true ? 1 : 0,
    );
  }

  remove(name: string): void {
    this.ctx.storage.sql.exec("DELETE FROM channels WHERE folded = ?", fold(name));
  }

  count(): number {
    return this.ctx.storage.sql.exec<{ n: number }>("SELECT count(*) AS n FROM channels").one().n;
  }

  list(): readonly ListEntry[] {
    const rows = this.ctx.storage.sql.exec<Row>("SELECT name, users, topic, secret FROM channels ORDER BY users DESC LIMIT 1000");

    return rows.toArray().map((row) => ({ name: row.name, users: row.users, topic: row.topic, secret: row.secret === 1 }));
  }

  putUser(owner: NickOwner): void {
    putUser(this.ctx.storage.sql, owner);
  }

  dropUser(nick: string, sid: string): void {
    dropUser(this.ctx.storage.sql, nick, sid);
  }

  who(mask: string): readonly NickOwner[] {
    return whoUsers(this.ctx.storage.sql, mask);
  }

  lusers(): Lusers {
    return lusers(this.ctx.storage.sql, this.count());
  }

  userCounts(): UserCounts {
    return userCounts(this.ctx.storage.sql);
  }

  // LUSERS' channel count and peak user count; `users` is the current total across shards.
  summary(users: number): LusersSummary {
    return { channels: this.count(), max: peak(this.ctx.storage.sql, users) };
  }
}
