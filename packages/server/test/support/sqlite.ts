import { defined } from "@nosplit/protocol";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

// DurableObjectStorage's SQL over node:sqlite, so storage code runs against real SQL in unit tests. `db` lets a
// test plant rows other code wrote.
export interface SqliteStorage {
  readonly storage: DurableObjectStorage;
  readonly sql: SqlStorage;
  readonly db: DatabaseSync;
}

export function sqliteStorage(): SqliteStorage {
  const db = new DatabaseSync(":memory:");

  const exec = <T extends Record<string, SqlStorageValue>>(query: string, ...bindings: SQLInputValue[]): SqlStorageCursor<T> => {
    // Migrations are several statements with no bindings; prepare takes one.
    const many = bindings.length === 0 && query.trim().replace(/;$/, "").includes(";");
    const statement = many ? null : db.prepare(query);

    if (statement === null) db.exec(query);

    // SAFETY: node:sqlite rows hold the same SQL values SqlStorage rows do, under the queried column names.
    const rows = (statement === null ? [] : statement.columns().length === 0 ? (statement.run(...bindings), []) : statement.all(...bindings)) as T[];
    const iterator = rows.values();

    // SAFETY: the code under test reads cursors only through next, toArray, one and iteration.
    return Object.assign(iterator, {
      toArray: () => rows,
      one: () => defined(rows[0], "one row"),
      raw: () => iterator,
      close: () => undefined,
      columnNames: [],
      rowsRead: rows.length,
      rowsWritten: 0,
      [Symbol.iterator]: () => iterator,
    }) as SqlStorageCursor<T>;
  };

  // SAFETY: as above, only exec is used.
  const sql = { exec } as SqlStorage;
  // SAFETY: SqlStore and durability's migrate use only sql and transactionSync.
  const storage = { sql, transactionSync: <T>(closure: () => T): T => closure() } as DurableObjectStorage;

  return { storage, sql, db };
}
