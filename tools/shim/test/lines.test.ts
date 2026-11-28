import { describe, expect, it } from "vitest";

import { LineSplitter, frameFor, frameToLine } from "../src/lines.ts";

const encoder = new TextEncoder();
const bytes = encoder.encode.bind(encoder);
const text = (lines: Uint8Array[]): string[] => lines.map((line) => new TextDecoder().decode(line));

describe("LineSplitter", () => {
  it("splits CRLF and bare LF, drops empty lines, keeps partial lines", () => {
    const splitter = new LineSplitter();
    expect(text(splitter.push(bytes("NICK a\r\nUSER a 0 * :a\n\r\nPRIV")))).toEqual(["NICK a", "USER a 0 * :a"]);
    expect(splitter.pendingBytes).toBe(4);
    expect(text(splitter.push(bytes("MSG #c :hi\r")))).toEqual([]);
    expect(text(splitter.push(bytes("\n")))).toEqual(["PRIVMSG #c :hi"]);
  });

  it("keeps a CR that is not before LF", () => {
    expect(text(new LineSplitter().push(bytes("a\rb\n")))).toEqual(["a\rb"]);
  });
});

describe("frames", () => {
  it("sends valid UTF-8 as text and invalid bytes as binary", () => {
    expect(frameFor(bytes("PRIVMSG #c :héllo"))).toBe("PRIVMSG #c :héllo");
    const invalid = new Uint8Array([0x50, 0xff, 0x41]);
    expect(frameFor(invalid)).toEqual(invalid);
  });

  it("adds exactly one CRLF", () => {
    expect(frameToLine("PING x")).toBe("PING x\r\n");
    expect(frameToLine("PING x\r\n")).toBe("PING x\r\n");
  });
});
