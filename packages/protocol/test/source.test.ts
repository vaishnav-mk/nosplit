import { describe, expect, it } from "vitest";
import { formatSource, parseSource } from "../src/index.ts";
import userhost from "./fixtures/userhost-split.json";

describe("parseSource: ircdocs userhost-split", () => {
  it.each(userhost.tests.map((test) => [test.source, test.atoms] as const))("%j", (source, atoms) => {
    const expected = { nick: atoms.nick, user: atoms.user ?? "", host: atoms.host ?? "" };

    expect(parseSource(source)).toEqual(expected);
    expect(formatSource(expected)).toBe(source);
  });
});

describe("parseSource", () => {
  it("gives null for server names and empty input", () => {
    expect(parseSource("irc.example.com")).toBeNull();
    expect(parseSource("")).toBeNull();
  });

  it("splits at the first '!' and the first '@'", () => {
    expect(parseSource("n!u@h.example!x")).toEqual({ nick: "n", user: "u", host: "h.example!x" });
  });

  it("round trips a full source", () => {
    expect(formatSource({ nick: "nick", user: "~user", host: "host.example" })).toBe("nick!~user@host.example");
  });
});
