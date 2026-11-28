import { describe, expect, it } from "vitest";
import { format, message, parse, type Message } from "../src/index.ts";
import join from "./fixtures/msg-join.json";
import split from "./fixtures/msg-split.json";

describe("parse: ircdocs msg-split", () => {
  // Commands are uppercased by contract, so fixture verbs like "foo" compare as "FOO".
  it.each(split.tests.map((test) => [test.input, test.atoms] as const))("%j", (input, atoms) => {
    expect(parse(input)).toEqual({
      tags: new Map(Object.entries(atoms.tags ?? {})),
      source: atoms.source ?? null,
      command: atoms.verb.toUpperCase(),
      params: atoms.params ?? [],
    });
  });
});

describe("format: ircdocs msg-join", () => {
  it.each(join.tests.map((test) => [test.desc, test] as const))("%s", (_, test) => {
    const built: Message = {
      tags: new Map(Object.entries(test.atoms.tags ?? {})),
      source: test.atoms.source ?? null,
      command: test.atoms.verb,
      params: test.atoms.params ?? [],
    };

    expect(test.matches).toContain(format(built));
  });
});

describe("parse", () => {
  it.each(["", "   ", ":src", ":src ", "@a=b", "@a=b ", ": PRIVMSG x", "PRIV1 x", "12 x", "1234 x"])("rejects %j", (line) => {
    expect(parse(line)).toBeNull();
  });

  it("uppercases commands and keeps numerics", () => {
    expect(parse("privmsg #a :hi")?.command).toBe("PRIVMSG");
    expect(parse(":srv 001 nick :Welcome")?.command).toBe("001");
  });

  it("strips a trailing CRLF or LF", () => {
    expect(parse("PING :x\r\n")?.params).toEqual(["x"]);
    expect(parse("PING x\n")?.params).toEqual(["x"]);
  });

  it("keeps an empty trailing param and colons inside params", () => {
    expect(parse("TOPIC #a :")?.params).toEqual(["#a", ""]);
    expect(parse("PRIVMSG #a a:b ::c")?.params).toEqual(["#a", "a:b", ":c"]);
  });

  it("treats tabs as part of a param", () => {
    expect(parse("FOO a\tb c")?.params).toEqual(["a\tb", "c"]);
  });
});

describe("format", () => {
  it("adds ':' only to a last param that needs it", () => {
    expect(format(message("PRIVMSG", ["#a", "hi"]))).toBe("PRIVMSG #a hi");
    expect(format(message("PRIVMSG", ["#a", "hi there"]))).toBe("PRIVMSG #a :hi there");
    expect(format(message("PRIVMSG", ["#a", ":)"]))).toBe("PRIVMSG #a ::)");
    expect(format(message("TOPIC", ["#a", ""]))).toBe("TOPIC #a :");
    expect(format(message("QUIT", []))).toBe("QUIT");
  });

  it("writes source and tags", () => {
    const tags = new Map([
      ["msgid", "x y"],
      ["+draft/react", ""],
    ]);

    expect(format(message("NOTICE", ["n", "t"], "irc.example", tags))).toBe("@msgid=x\\sy;+draft/react :irc.example NOTICE n t");
  });

  it("rejects params that would change the message structure", () => {
    expect(() => format(message("PRIVMSG", ["a b", "x"]))).toThrow(RangeError);
    expect(() => format(message("PRIVMSG", ["", "x"]))).toThrow(RangeError);
    expect(() => format(message("PRIVMSG", [":a", "x"]))).toThrow(RangeError);
    expect(() => format(message("PRIVMSG", ["#a", "hi\r\nQUIT"]))).toThrow(RangeError);
    expect(() => format(message("PRIVMSG", ["#a", "x"], "src\nQUIT"))).toThrow(RangeError);
  });

  it("round trips through parse", () => {
    const line = "@time=2024-01-01T00:00:00.000Z;a=\\:\\s\\\\ :n!u@h PRIVMSG #chan :hello : world";
    const parsed = parse(line);

    expect(parsed).not.toBeNull();

    if (parsed !== null) expect(format(parsed)).toBe(line);
  });
});

describe("message", () => {
  it("defaults source and tags and uppercases the command", () => {
    expect(message("join", ["#a"])).toEqual({ tags: new Map(), source: null, command: "JOIN", params: ["#a"] });
  });
});
