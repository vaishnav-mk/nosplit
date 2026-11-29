import { AccountFailure, type AccountOutcome } from "../../wire/accounts.ts";
import { checkPassword, hashPassword } from "./password.ts";

// What one Account object stores, under its folded name. The password is only ever stored hashed.
export interface AccountRecord {
  readonly name: string;
  readonly hash: string;
  readonly created: number;
}

interface Failures {
  readonly count: number;
  readonly since: number;
}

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
  if (storage.get<AccountRecord>(RECORD) !== undefined) return { ok: false, reason: AccountFailure.Exists };

  const hash = await hashPassword(password);

  // Another registration may have finished while this one hashed.
  if (storage.get<AccountRecord>(RECORD) !== undefined) return { ok: false, reason: AccountFailure.Exists };

  storage.put(RECORD, { name, hash, created: now } satisfies AccountRecord);

  return { ok: true, account: name };
}

export async function login(storage: AccountStorage, password: string, now: number): Promise<AccountOutcome> {
  const stored = storage.get<Failures>(FAILURES);
  const failures = stored !== undefined && now - stored.since < FAILURE_WINDOW_MS ? stored : { count: 0, since: now };

  // Failures don't say why, so a client can't tell a wrong password from a throttled or missing account.
  if (failures.count >= FAILURE_LIMIT) return FAILED;

  const record = storage.get<AccountRecord>(RECORD) ?? null;
  const matches = await checkPassword(password, record?.hash ?? null);

  if (record === null) return FAILED;

  if (matches) {
    storage.delete(FAILURES);

    return { ok: true, account: record.name };
  }

  storage.put(FAILURES, { count: failures.count + 1, since: failures.since } satisfies Failures);

  return FAILED;
}
