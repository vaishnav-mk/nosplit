import { fold } from "@nosplit/protocol";
import { DurableObject } from "cloudflare:workers";
import { migrate, type DurableMigrations } from "durability";

import type { ListEntry, NickOwner } from "../../wire/frames.ts";
import type { Lusers } from "../../wire/queries.ts";
import { dropUser, lusers, putUser, USERS_MIGRATIONS, whoUsers } from "./users.ts";

const MIGRATIONS: DurableMigrations = [
  {
    name: "0001_channels",
    up: "CREATE TABLE channels (folded TEXT PRIMARY KEY, name TEXT NOT NULL, users INTEGER NOT NULL, topic TEXT NOT NULL);",
    down: "DROP TABLE channels;",
  },
  ...USERS_MIGRATIONS,
];

type Row = { name: string; users: number; topic: string };

// Channel list for LIST, fed by channels; user index for WHO masks and LUSERS, fed by Nick objects.
export class Directory extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    migrate(ctx.storage, MIGRATIONS);
  }

  update(entry: ListEntry): void {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO channels (folded, name, users, topic) VALUES (?, ?, ?, ?)",
      fold(entry.name),
      entry.name,
      entry.users,
      entry.topic,
    );
  }

  remove(name: string): void {
    this.ctx.storage.sql.exec("DELETE FROM channels WHERE folded = ?", fold(name));
  }

  count(): number {
    return this.ctx.storage.sql.exec<{ n: number }>("SELECT count(*) AS n FROM channels").one().n;
  }

  list(): readonly ListEntry[] {
    const rows = this.ctx.storage.sql.exec<Row>("SELECT name, users, topic FROM channels ORDER BY users DESC LIMIT 1000");

    return rows.toArray().map((row) => ({ name: row.name, users: row.users, topic: row.topic }));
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
}
