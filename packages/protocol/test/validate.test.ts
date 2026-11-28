import { describe, expect, it } from "vitest";
import { isChannelName, isValidNick } from "../src/index.ts";

describe("isValidNick", () => {
  it.each(["nick", "Nick_1", "[away]", "a|b", "`x", "^_^", "{}", "1abc"])("accepts %j", (nick) => {
    expect(isValidNick(nick, 30)).toBe(true);
  });

  it.each(["", "a b", "a,b", "a*", "a?", "a!b", "a@b", "a.b", "a:b", ":a", "$a", "#a", "&a", "~a", "@a", "%a", "+a", "-a", "Işıl", "a\x01"])(
    "rejects %j",
    (nick) => {
      expect(isValidNick(nick, 30)).toBe(false);
    },
  );

  it("enforces the length limit", () => {
    expect(isValidNick("a".repeat(9), 9)).toBe(true);
    expect(isValidNick("a".repeat(10), 9)).toBe(false);
  });
});


describe("isChannelName", () => {
  it.each(["#a", "&local", "#chan-name", "#ünï", "##"])("accepts %j", (name) => {
    expect(isChannelName(name, "#&", 50)).toBe(true);
  });

  it.each(["", "#", "a", "+a", "#a b", "#a,b", "#a\x07", "#a\x7f"])("rejects %j", (name) => {
    expect(isChannelName(name, "#&", 50)).toBe(false);
  });

  it("counts the length limit in UTF-8 bytes", () => {
    expect(isChannelName("#éé", "#", 5)).toBe(true);
    expect(isChannelName("#ééé", "#", 5)).toBe(false);
  });
});

