import { describe, expect, it } from "vitest";

import { checkOper } from "../../src/objects/account/opers.ts";
import { checkPassword, hashPassword, ITERATIONS, sameBytes } from "../../src/objects/account/password.ts";
import { FAILURE_LIMIT, login, registerAccount } from "../../src/objects/account/records.ts";
import { Auth } from "../../src/session/registration/sasl.ts";
import { memoryStorage } from "../support/accounts.ts";


describe("passwords", () => {
  it("hashes with a fresh salt at 100k iterations and checks", async () => {
    const [first, second] = await Promise.all([hashPassword("sesame"), hashPassword("sesame")]);

    expect(first).toMatch(new RegExp(`^pbkdf2-sha256:${ITERATIONS}:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$`));
    expect(first).not.toBe(second);
    expect(first).not.toContain("sesame");
    expect(await checkPassword("sesame", first)).toBe(true);
    expect(await checkPassword("Sesame", first)).toBe(false);
    expect(await checkPassword("sesame", null)).toBe(false);
    expect(await checkPassword("sesame", "pbkdf2-sha256:100000:!!:!!")).toBe(false);
    expect(await checkPassword("sesame", first.replace("100000", "1000000"))).toBe(false);
  });

  it("compares bytes of any length", () => {
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false);
    expect(sameBytes(new Uint8Array([1]), new Uint8Array([]))).toBe(false);
  });

  it("finds operators by folded name", async () => {
    const opers = `alice:${await hashPassword("one")}, OperUser:${await hashPassword("two")}`;

    expect(await checkOper(opers, "operuser", "two")).toBe(true);
    expect(await checkOper(opers, "alice", "two")).toBe(false);
    expect(await checkOper(opers, "nobody", "two")).toBe(false);
    expect(await checkOper("", "alice", "one")).toBe(false);
  });
});

describe("account records", () => {
  it("registers once and logs in with the right password only", async () => {
    const storage = memoryStorage();

    expect(await registerAccount(storage, "Jilles", "sesame12", 0)).toEqual({ ok: true, account: "Jilles" });
    expect(await registerAccount(storage, "jilles", "other123", 0)).toEqual({ ok: false, reason: "exists" });
    expect(await login(storage, "sesame12", 0)).toEqual({ ok: true, account: "Jilles" });
    expect(await login(storage, "wrong", 0)).toEqual({ ok: false, reason: "failed" });
    expect(JSON.stringify(storage.get("record"))).not.toContain("sesame12");
  });

  it("refuses every login after too many failures until the window ends", async () => {
    const storage = memoryStorage();

    await registerAccount(storage, "jilles", "sesame12", 0);

    for (let attempt = 0; attempt < FAILURE_LIMIT; attempt += 1) await login(storage, "wrong", 1000);

    expect(await login(storage, "sesame12", 2000)).toEqual({ ok: false, reason: "failed" });
    expect(await login(storage, "sesame12", 61_001)).toEqual({ ok: true, account: "jilles" });
  });

  it("fails a login to a missing account without storing anything", async () => {
    const storage = memoryStorage();

    expect(await login(storage, "x", 0)).toEqual({ ok: false, reason: "failed" });
    expect(storage.get("failures")).toBeUndefined();
    expect(storage.get("record")).toBeUndefined();
  });
});

describe("SASL PLAIN exchange", () => {
  it("challenges, then decodes one chunk", () => {
    const auth = new Auth();

    expect(auth.authenticate("plain")).toEqual({ kind: "challenge" });
    expect(auth.authenticate(btoa("\0jilles\0sesame"))).toEqual({ kind: "plain", credentials: { name: "jilles", password: "sesame" } });
  });

  it("joins 400-byte chunks and ends on + after an exact multiple", () => {
    const password = "x".repeat(592);
    const encoded = btoa(`foo\0foo\0${password}`);
    const auth = new Auth();

    auth.authenticate("PLAIN");
    expect(auth.authenticate(encoded.slice(0, 400))).toEqual({ kind: "more" });
    expect(auth.authenticate(encoded.slice(400))).toEqual({ kind: "more" });
    expect(auth.authenticate("+")).toEqual({ kind: "plain", credentials: { name: "foo", password } });
  });

  it("rejects bad input and resets for a retry", () => {
    const auth = new Auth();

    expect(auth.authenticate("SCRAM-SHA-256")).toEqual({ kind: "unknown" });
    auth.authenticate("PLAIN");
    expect(auth.authenticate("!!!")).toEqual({ kind: "fail" });
    auth.authenticate("PLAIN");
    expect(auth.authenticate("A".repeat(401))).toEqual({ kind: "toolong" });
    auth.authenticate("PLAIN");
    expect(auth.authenticate("*")).toEqual({ kind: "aborted" });
    expect(auth.authenticate("PLAIN")).toEqual({ kind: "challenge" });
  });

  it.each([
    ["an empty name", "\0\0sesame"],
    ["an empty password", "\0jilles\0"],
    ["a NUL in the password", "\0jilles\0sesa\0me"],
    ["another authzid", "other\0jilles\0sesame"],
    ["an invalid name", "\0bad name\0sesame"],
  ])("fails %s", (_name, payload) => {
    const auth = new Auth();

    auth.authenticate("PLAIN");
    expect(auth.authenticate(btoa(payload))).toEqual({ kind: "fail" });
  });

  it("fails an endless response instead of buffering it", () => {
    const auth = new Auth();

    auth.authenticate("PLAIN");

    const steps = Array.from({ length: 10 }, () => auth.authenticate("A".repeat(400)).kind);

    expect(steps).toContain("fail");
  });

  it("accepts a matching authzid and throttles a session after five failures", () => {
    const auth = new Auth();

    auth.authenticate("PLAIN");
    expect(auth.authenticate(btoa("Jilles\0jilles\0sesame"))).toMatchObject({ kind: "plain" });

    for (let attempt = 0; attempt < 5; attempt += 1) auth.failed(0);

    expect(auth.throttled(59_999)).toBe(true);
    expect(auth.throttled(60_000)).toBe(false);
  });
});
