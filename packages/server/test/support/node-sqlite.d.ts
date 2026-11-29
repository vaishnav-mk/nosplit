// The part of node:sqlite the SQL-backed tests use (test/support/sqlite.ts). This project leaves Node's types out:
// they would let Worker code use Node APIs the runtime doesn't have.
declare module "node:sqlite" {
  export type SQLInputValue = null | number | bigint | string | Uint8Array;
  export type SQLOutputValue = null | number | bigint | string | Uint8Array;

  export interface StatementResultingChanges {
    readonly changes: number | bigint;
    readonly lastInsertRowid: number | bigint;
  }

  export interface StatementSync {
    all(...values: SQLInputValue[]): Record<string, SQLOutputValue>[];
    get(...values: SQLInputValue[]): Record<string, SQLOutputValue> | undefined;
    run(...values: SQLInputValue[]): StatementResultingChanges;
    columns(): readonly { readonly name: string }[];
  }

  export interface DatabaseSync {
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
  }

  export const DatabaseSync: new (path: string) => DatabaseSync;
}
