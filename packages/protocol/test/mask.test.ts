import { describe, expect, it } from "vitest";
import { completeMask, matchMask } from "../src/index.ts";
import masks from "./fixtures/mask-match.json";

describe("matchMask: ircdocs mask-match", () => {
  for (const test of masks.tests) {
    it.each(test.matches)(`${test.mask} matches %j`, (subject) => {
      expect(matchMask(test.mask, subject)).toBe(true);
    });

    it.each(test.fails)(`${test.mask} does not match %j`, (subject) => {
      expect(matchMask(test.mask, subject)).toBe(false);
    });
  }
});

describe("matchMask", () => {
  it("handles empty masks and stars", () => {
    expect(matchMask("*", "")).toBe(true);
    expect(matchMask("", "")).toBe(true);
    expect(matchMask("", "a")).toBe(false);
    expect(matchMask("a**b", "ab")).toBe(true);
    expect(matchMask("*a*b*c*", "xxaxxbxxc")).toBe(true);
    expect(matchMask("*a*b*c*", "xxaxxcxxb")).toBe(false);
  });

  it("casefolds with the given casemapping", () => {
    expect(matchMask("NICK!*@*", "nick!u@h")).toBe(true);
    expect(matchMask("a[b]!*@*", "a{b}!u@h")).toBe(false);
    expect(matchMask("a[b]!*@*", "a{b}!u@h", "rfc1459")).toBe(true);
  });

  it("counts '?' as one code point", () => {
    expect(matchMask("?!*@*", "😀!u@h")).toBe(true);
  });

  it("stays fast on pathological input", () => {
    const start = Date.now();

    expect(matchMask(`${"*a".repeat(50)}b`, "a".repeat(5000))).toBe(false);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe("completeMask", () => {
  it.each([
    ["nick", "nick!*@*"],
    ["*@h", "*!*@h"],
    ["user@host", "*!user@host"],
    ["nick!user", "nick!user@*"],
    ["n!u@h", "n!u@h"],
    ["!u@h", "*!u@h"],
    ["n!@h", "n!*@h"],
    ["n!u@", "n!u@*"],
    ["", "*!*@*"],
  ])("%j -> %j", (value, expected) => {
    expect(completeMask(value)).toBe(expected);
  });
});
