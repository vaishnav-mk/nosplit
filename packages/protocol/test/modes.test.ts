import { describe, expect, it } from "vitest";
import { DEFAULT_MODE_SPEC as spec, formatModes, parseModes } from "../src/index.ts";

describe("parseModes with the default spec", () => {
  it("parses flags, args and direction changes", () => {
    expect(parseModes("+o-v+nt", ["a", "b"], spec)).toEqual({
      changes: [
        { add: true, mode: "o", arg: "a" },
        { add: false, mode: "v", arg: "b" },
        { add: true, mode: "n", arg: null },
        { add: true, mode: "t", arg: null },
      ],
      unknown: [],
    });
  });

  it("defaults to adding without a leading sign", () => {
    expect(parseModes("i", [], spec).changes).toEqual([{ add: true, mode: "i", arg: null }]);
  });

  it("takes args for k on set and unset, and for l only on set", () => {
    expect(parseModes("+kl-lk", ["key", "10", "key"], spec).changes).toEqual([
      { add: true, mode: "k", arg: "key" },
      { add: true, mode: "l", arg: "10" },
      { add: false, mode: "l", arg: null },
      { add: false, mode: "k", arg: "key" },
    ]);
  });

  it("treats a list mode without an arg as a query", () => {
    expect(parseModes("+b", [], spec).changes).toEqual([{ add: true, mode: "b", arg: null }]);
    expect(parseModes("+beI", ["*!*@a", "*!*@b", "*!*@c"], spec).changes).toEqual([
      { add: true, mode: "b", arg: "*!*@a" },
      { add: true, mode: "e", arg: "*!*@b" },
      { add: true, mode: "I", arg: "*!*@c" },
    ]);
  });

  it("drops modes that are missing a required arg", () => {
    expect(parseModes("+okl", [], spec).changes).toEqual([]);
    expect(parseModes("-o", [], spec).changes).toEqual([]);
  });

  it("allows -k without an arg", () => {
    expect(parseModes("-k", [], spec).changes).toEqual([{ add: false, mode: "k", arg: null }]);
  });

  it("collects unknown modes without consuming args", () => {
    expect(parseModes("+zoQ", ["nick"], spec)).toEqual({
      changes: [{ add: true, mode: "o", arg: "nick" }],
      unknown: ["z", "Q"],
    });
  });

  it("ignores surplus args", () => {
    expect(parseModes("+m", ["x"], spec).changes).toEqual([{ add: true, mode: "m", arg: null }]);
  });
});

describe("formatModes", () => {
  it("groups signs and appends args in order", () => {
    expect(
      formatModes([
        { add: true, mode: "o", arg: "a" },
        { add: false, mode: "v", arg: "b" },
      ]),
    ).toEqual(["+o-v", "a", "b"]);
    expect(
      formatModes([
        { add: true, mode: "n", arg: null },
        { add: true, mode: "t", arg: null },
        { add: true, mode: "l", arg: "5" },
        { add: false, mode: "i", arg: null },
      ]),
    ).toEqual(["+ntl-i", "5"]);
  });

  it("returns nothing for no changes", () => {
    expect(formatModes([])).toEqual([]);
  });

  it("round trips with parseModes", () => {
    const [modes = "", ...args] = ["+ok-b+l", "nick", "key", "*!*@h", "7"];
    const parsed = parseModes(modes, args, spec);

    expect(formatModes(parsed.changes)).toEqual([modes, ...args]);
  });
});
