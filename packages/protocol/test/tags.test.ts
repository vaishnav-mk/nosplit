import { describe, expect, it } from "vitest";
import { escapeTagValue, formatTags, parseTags, unescapeTagValue } from "../src/index.ts";

describe("tag values", () => {
  it.each([
    ["", ""],
    ["plain", "plain"],
    ["a;b", "a\\:b"],
    ["a b", "a\\sb"],
    ["a\\b", "a\\\\b"],
    ["a\r\nb", "a\\r\\nb"],
    ["\\s;", "\\\\s\\:"],
    ["ünï 😀", "ünï\\s😀"],
  ])("%j <-> %j", (raw, escaped) => {
    expect(escapeTagValue(raw)).toBe(escaped);
    expect(unescapeTagValue(escaped)).toBe(raw);
  });

  it("drops unknown escapes and a trailing backslash", () => {
    expect(unescapeTagValue("a\\bc")).toBe("abc");
    expect(unescapeTagValue("abc\\")).toBe("abc");
  });

  it("round trips every ASCII character", () => {
    const all = Array.from({ length: 127 }, (_, code) => String.fromCharCode(code + 1)).join("");

    expect(unescapeTagValue(escapeTagValue(all))).toBe(all);
    expect(escapeTagValue(all)).not.toMatch(/[ ;\r\n]/);
  });
});

describe("parseTags / formatTags", () => {
  it("parses keys without values as empty strings and lets later keys win", () => {
    expect(parseTags("a;b=;c=1;a=2")).toEqual(
      new Map([
        ["a", "2"],
        ["b", ""],
        ["c", "1"],
      ]),
    );
  });

  it("skips empty keys", () => {
    expect(parseTags(";;=x;k=v")).toEqual(new Map([["k", "v"]]));
  });

  it("writes empty values without '='", () => {
    const tags = new Map([
      ["a", ""],
      ["b", "x;y"],
    ]);

    expect(formatTags(tags)).toBe("a;b=x\\:y");
    expect(parseTags(formatTags(tags))).toEqual(tags);
  });
});
