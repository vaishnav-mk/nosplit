import * as v from "valibot";

import { Invalid, valid } from "../../shared/decode.ts";
import { AccountFailure, type AccountOutcome } from "../../wire/accounts.ts";
import { checkPassword, hashPassword } from "./password.ts";

// What one Account object stores, under its folded name. The password is only ever stored hashed.
const AccountRecordSchema = v.object({ name: v.string(), hash: v.string(), created: v.number() });

export type AccountRecord = v.InferOutput<typeof AccountRecordSchema>;

const FailuresSchema = v.object({ count: v.number(), since: v.number() });

type Failures = v.InferOutput<typeof FailuresSchema>;

// The slice of SyncKvStorage the account logic uses, so tests can hand it a Map.
export interface AccountStorage {
  get<T>(key: string): T | undefined;
  put<T>(key: string, value: T): void;
  delete(key: string): boolean;
}

const RECORD = "record";
const FAILURES = "failures";

// Failed logins per account before it refuses every attempt until the window ends.
export const FAILURE_LIMIT = 5;
export const FAILURE_WINDOW_MS = 60_000;
const FAILED: AccountOutcome = { ok: false, reason: AccountFailure.Failed };

export async function registerAccount(storage: AccountStorage, name: string, password: string, now: number): Promise<AccountOutcome> {
  if (storage.get(RECORD) !== undefined) return { ok: false, reason: AccountFailure.Exists };

  const hash = await hashPassword(password);

  // Another registration may have finished while this one hashed.
  if (storage.get(RECORD) !== undefined) return { ok: false, reason: AccountFailure.Exists };

  storage.put(RECORD, { name, hash, created: now } satisfies AccountRecord);

  return { ok: true, account: name };
}

// A stored value that fails its schema (written by other code) reads as absent here, logged. Register checks the raw
// record, so an account it can't read is never overwritten.
export async function login(storage: AccountStorage, password: string, now: number): Promise<AccountOutcome> {
  const stored = storage.get(FAILURES);
  const known = stored !== undefined && valid(FailuresSchema, stored, Invalid.Row, { key: FAILURES });
  const failures = known && now - stored.since < FAILURE_WINDOW_MS ? stored : { count: 0, since: now };

  // Failures don't say why, so a client can't tell a wrong password from a throttled or missing account.
  if (failures.count >= FAILURE_LIMIT) return FAILED;

  const raw = storage.get(RECORD);
  const record = raw !== undefined && valid(AccountRecordSchema, raw, Invalid.Row, { key: RECORD }) ? raw : null;
  const matches = await checkPassword(password, record?.hash ?? null);

  if (record === null) return FAILED;

  if (matches) {
    storage.delete(FAILURES);

    return { ok: true, account: record.name };
  }

  storage.put(FAILURES, { count: failures.count + 1, since: failures.since } satisfies Failures);

  return FAILED;
}
