import { fold } from "@nosplit/protocol";
import { DurableObject } from "cloudflare:workers";
import { migrate, type DurableMigrations } from "durability";
import * as v from "valibot";

import { Invalid, valid } from "../../shared/decode.ts";
import type { ListEntry, NickOwner } from "../../wire/frames.ts";
import type { Lusers, LusersSummary, UserCounts } from "../../wire/queries.ts";
import { sweep, SWEEP_MS } from "./sweep.ts";
import { clearUser, dropUser, indexRows, lusers, peak, putUser, userCounts, USERS_MIGRATIONS, whoUsers } from "./users.ts";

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

const SUSPECTS = "suspects";

// Named "directory": the channel list for LIST, fed by channels, and the LUSERS peak.
// Named "users:<n>" (shards.ts): one shard of the user index for WHO masks and LUSERS, fed by Nick objects.
export class Directory extends DurableObject<Env> {
  #armed = false;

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

  // A channel exists while it has members; relays ask before touching a Channel object for a name.
  listed(name: string): boolean {
    return this.ctx.storage.sql.exec("SELECT 1 FROM channels WHERE folded = ?", fold(name)).toArray().length > 0;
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
    this.#arm();
  }

  // Before Nick objects cleared by nick alone; kept for those on older code during a deploy.
  dropUser(nick: string, sid: string): void {
    dropUser(this.ctx.storage.sql, nick, sid);
  }

  clearUser(folded: string): void {
    clearUser(this.ctx.storage.sql, folded);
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

  // User shards sweep out ghosts: users whose relay lost their session without a quit (sweep.ts).
  override async alarm(): Promise<void> {
    const { sql, kv } = this.ctx.storage;
    const suspects = kv.get(SUSPECTS);

    const rows = await sweep({
      rows: () => indexRows(sql),
      absent: (relay, sids) => this.env.RELAY.getByName(relay).absent(sids),
      expire: (row) => this.env.NICK.getByName(row.folded).expire(row.sid),
      drop: (row) => dropUser(sql, row.folded, row.sid),
      suspects: suspects !== undefined && valid(v.array(v.string()), suspects, Invalid.Row, { key: SUSPECTS }) ? suspects : [],
      remember: (suspects) => kv.put(SUSPECTS, suspects),
    });

    if (rows > 0) await this.ctx.storage.setAlarm(Date.now() + SWEEP_MS);
    else this.#armed = false;
  }

  #arm(): void {
    if (this.#armed) return;

    this.#armed = true;
    this.ctx.waitUntil(this.ctx.storage.getAlarm().then((at) => (at === null ? this.ctx.storage.setAlarm(Date.now() + SWEEP_MS) : undefined)));
  }

  // LUSERS' channel count and peak user count; `users` is the current total across shards.
  summary(users: number): LusersSummary {
    return { channels: this.count(), max: peak(this.ctx.storage.sql, users) };
  }
}
