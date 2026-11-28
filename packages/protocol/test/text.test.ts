import { describe, expect, it } from "vitest";
import { splitText, utf8Length } from "../src/index.ts";

describe("utf8Length", () => {
  it.each([
    ["", 0],
    ["abc", 3],
    ["é", 2],
    ["€", 3],
    ["😀", 4],
    ["a😀é", 7],
    ["\ud800", 3],
  ])("%j is %i bytes", (value, bytes) => {
    expect(utf8Length(value)).toBe(bytes);
  });
});

describe("splitText", () => {
  it("returns short text unchanged", () => {
    expect(splitText("hello", 10)).toEqual(["hello"]);
    expect(splitText("", 10)).toEqual([""]);
  });

  it("prefers the last space that fits and drops it", () => {
    expect(splitText("hello big world", 10)).toEqual(["hello big", "world"]);
    expect(splitText("aaaa bbbb", 4)).toEqual(["aaaa", "bbbb"]);
  });

  it("hard splits a word longer than the limit", () => {
    expect(splitText("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
  });

  it("never splits a code point", () => {
    const chunks = splitText("ééééé", 3);

    expect(chunks).toEqual(["é", "é", "é", "é", "é"]);
    expect(splitText("a😀b", 4)).toEqual(["a", "😀", "b"]);
    expect(splitText("€€€", 7)).toEqual(["€€", "€"]);
  });

  it("keeps every chunk within the byte limit and loses only split spaces", () => {
    const text = "Ünïcödé 😀 text with ümlauts and €uro signs, repeated. ".repeat(20);
    const chunks = splitText(text, 50);

    for (const chunk of chunks) expect(utf8Length(chunk)).toBeLessThanOrEqual(50);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(text.replace(/\s+/g, " "));
  });

  it("emits one code point per chunk when the limit is smaller than it", () => {
    expect(splitText("😀😀", 2)).toEqual(["😀", "😀"]);
  });
});
