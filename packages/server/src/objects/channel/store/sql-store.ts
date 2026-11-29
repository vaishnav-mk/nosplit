import { fold } from "@nosplit/protocol";
import { migrate, type DurableMigrations } from "durability";

import { decodeJson, Invalid } from "../../../shared/decode.ts";
import { NetworkEventSchema, UserSchema, type NetworkEvent, type Sequenced } from "../../../wire/events.ts";
import type { ChannelStore, HistoryRange, SettingKey, StoredMember } from "./store.ts";

const HISTORY_KEEP = 1000;
const PRUNE_EVERY = 100;

const MIGRATIONS: DurableMigrations = [
  {
    name: "0001_channel",
    up: `CREATE TABLE members (sid TEXT PRIMARY KEY, relay TEXT NOT NULL, nick TEXT NOT NULL, user TEXT NOT NULL,
           modes TEXT NOT NULL, joined_at INTEGER NOT NULL, detached_at INTEGER);
         CREATE INDEX members_nick ON members (nick);
         CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
         CREATE TABLE history (seq INTEGER PRIMARY KEY, event TEXT NOT NULL);`,
    down: "DROP TABLE members; DROP TABLE settings; DROP TABLE history;",
  },
  {
    name: "0002_history_lookup",
    up: `CREATE INDEX history_msgid ON history (json_extract(event, '$.id'));
         CREATE INDEX history_at ON history (json_extract(event, '$.at'));`,
    down: "DROP INDEX history_msgid; DROP INDEX history_at;",
  },
  {
    name: "0003_privileged_members",
    up: "CREATE INDEX members_privileged ON members (relay) WHERE modes != '';",
    down: "DROP INDEX members_privileged;",
  },
];

type MemberRow = {
  sid: string;
  relay: string;
  user: string;
  modes: string;
  joined_at: number;
  detached_at: number | null;
};

const MEMBER_COLUMNS = "sid, relay, user, modes, joined_at, detached_at";

type HistoryRow = { seq: number; event: string };

// Rows other code wrote that fail their schema read as absent: logged and skipped, never deleted.
function toMember(row: MemberRow): StoredMember | null {
  const user = decodeJson(UserSchema, row.user, Invalid.Row, { sid: row.sid });

  return user === null ? null : { sid: row.sid, relay: row.relay, user, modes: row.modes, joinedAt: row.joined_at, detachedAt: row.detached_at };
}

function toSequenced(row: HistoryRow): Sequenced[] {
  const event = decodeJson(NetworkEventSchema, row.event, Invalid.Row, { seq: row.seq });

  return event === null ? [] : [{ seq: row.seq, event }];
}

export class SqlStore implements ChannelStore {
  readonly #sql: SqlStorage;
  #seq: number;
  // Kept in memory: count(*) scans every member, and ops ask several times each (50k members: ms per message).
  #count: number;

  constructor(storage: DurableObjectStorage) {
    migrate(storage, MIGRATIONS);
    this.#sql = storage.sql;
    this.#seq = this.#sql.exec<{ seq: number | null }>("SELECT max(seq) AS seq FROM history").one().seq ?? 0;
    this.#count = this.#sql.exec<{ n: number }>("SELECT count(*) AS n FROM members").one().n;
  }

  member(sid: string): StoredMember | null {
    const row = this.#sql.exec<MemberRow>(`SELECT ${MEMBER_COLUMNS} FROM members WHERE sid = ?`, sid).next();

    return row.done === true ? null : toMember(row.value);
  }

  memberByNick(nick: string): StoredMember | null {
    const row = this.#sql.exec<MemberRow>(`SELECT ${MEMBER_COLUMNS} FROM members WHERE nick = ?`, fold(nick)).next();

    return row.done === true ? null : toMember(row.value);
  }

  members(): readonly StoredMember[] {
    return this.#sql.exec<MemberRow>(`SELECT ${MEMBER_COLUMNS} FROM members ORDER BY joined_at`).toArray().flatMap((row) => toMember(row) ?? []);
  }

  count(): number {
    return this.#count;
  }

  privilegedRelays(): ReadonlySet<string> {
    const rows = this.#sql.exec<{ relay: string }>("SELECT DISTINCT relay FROM members WHERE modes != ''").toArray();

    return new Set(rows.map((row) => row.relay));
  }

  #has(sid: string): boolean {
    return this.#sql.exec("SELECT 1 FROM members WHERE sid = ?", sid).next().done !== true;
  }

  put(member: StoredMember): void {
    const fresh = !this.#has(member.sid);

    this.#sql.exec(
      `INSERT OR REPLACE INTO members (sid, relay, nick, user, modes, joined_at, detached_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      member.sid,
      member.relay,
      fold(member.user.nick),
      JSON.stringify(member.user),
      member.modes,
      member.joinedAt,
      member.detachedAt,
    );

    if (fresh) this.#count += 1;
  }

  remove(sid: string): void {
    if (!this.#has(sid)) return;

    this.#sql.exec("DELETE FROM members WHERE sid = ?", sid);
    this.#count -= 1;
  }

  setting(key: SettingKey): string | null {
    const row = this.#sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = ?", key).next();

    return row.done === true ? null : row.value.value;
  }

  set(key: SettingKey, value: string | null): void {
    if (value === null) this.#sql.exec("DELETE FROM settings WHERE key = ?", key);
    else this.#sql.exec("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", key, value);
  }

  reset(): void {
    this.#sql.exec("DELETE FROM settings");
  }

  append(event: NetworkEvent): number {
    this.#seq += 1;
    this.#sql.exec("INSERT INTO history (seq, event) VALUES (?, ?)", this.#seq, JSON.stringify(event));

    if (this.#seq % PRUNE_EVERY === 0) this.#sql.exec("DELETE FROM history WHERE seq <= ?", this.#seq - HISTORY_KEEP);

    return this.#seq;
  }

  since(seq: number, limit: number): readonly Sequenced[] {
    return this.#sql.exec<HistoryRow>("SELECT seq, event FROM history WHERE seq > ? ORDER BY seq LIMIT ?", seq, limit).toArray().flatMap(toSequenced);
  }

  seq(): number {
    return this.#seq;
  }

  messages({ after, before, limit, newest }: HistoryRange): readonly Sequenced[] {
    const rows = this.#sql
      .exec<HistoryRow>(
        `SELECT seq, event FROM history WHERE seq > ? AND seq < ? AND json_extract(event, '$.kind') = 'message'
           AND json_extract(event, '$.to') IS NULL ORDER BY seq ${newest ? "DESC" : "ASC"} LIMIT ?`,
        after,
        before,
        limit,
      )
      .toArray();

    const items = rows.flatMap(toSequenced);

    return newest ? items.reverse() : items;
  }

  seqOf(msgid: string): number | null {
    const row = this.#sql
      .exec<{ seq: number }>("SELECT seq FROM history WHERE json_extract(event, '$.id') = ? AND json_extract(event, '$.kind') = 'message'", msgid)
      .next();

    return row.done === true ? null : row.value.seq;
  }

  seqAt(at: number): number {
    const row = this.#sql
      .exec<{ seq: number }>("SELECT seq FROM history WHERE json_extract(event, '$.at') <= ? ORDER BY json_extract(event, '$.at') DESC, seq DESC LIMIT 1", at)
      .next();

    return row.done === true ? 0 : row.value.seq;
  }
}
