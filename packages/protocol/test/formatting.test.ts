import { describe, expect, it } from "vitest";
import { HEX_COLOUR, parseFormatting, stripFormatting, type Span } from "../src/index.ts";

const plain: Span = {
  text: "",
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  monospace: false,
  reverse: false,
  fg: null,
  bg: null,
};

describe("parseFormatting", () => {
  it("returns one plain span for plain text and none for empty text", () => {
    expect(parseFormatting("hi")).toEqual([{ ...plain, text: "hi" }]);
    expect(parseFormatting("")).toEqual([]);
  });

  it("toggles each style code", () => {
    expect(parseFormatting("\x02b\x02\x1di\x1d\x1fu\x1f\x1es\x1e\x11m\x11\x16r")).toEqual([
      { ...plain, text: "b", bold: true },
      { ...plain, text: "i", italic: true },
      { ...plain, text: "u", underline: true },
      { ...plain, text: "s", strike: true },
      { ...plain, text: "m", monospace: true },
      { ...plain, text: "r", reverse: true },
    ]);
  });

  it("parses foreground and background colours", () => {
    expect(parseFormatting("\x034red\x0304,12blue bg\x0399x")).toEqual([
      { ...plain, text: "red", fg: 4 },
      { ...plain, text: "blue bg", fg: 4, bg: 12 },
      { ...plain, text: "x", fg: 99, bg: 12 },
    ]);
  });

  it("reads at most two digits", () => {
    expect(parseFormatting("\x031234")).toEqual([{ ...plain, text: "34", fg: 12 }]);
  });

  it("resets both colours on a bare \\x03 and keeps a comma with no digit after it", () => {
    expect(parseFormatting("\x033,5a\x03b\x033,c")).toEqual([
      { ...plain, text: "a", fg: 3, bg: 5 },
      { ...plain, text: "b" },
      { ...plain, text: ",c", fg: 3 },
    ]);
    expect(parseFormatting("\x03,5x")).toEqual([{ ...plain, text: ",5x" }]);
  });

  it("resets everything on \\x0f", () => {
    expect(parseFormatting("\x02\x1d\x034,5a\x0fb")).toEqual([
      { ...plain, text: "a", bold: true, italic: true, fg: 4, bg: 5 },
      { ...plain, text: "b" },
    ]);
  });

  it("parses \\x04 hex colours", () => {
    expect(parseFormatting("\x04FF0000red\x04ff0000,00ff00both\x04x")).toEqual([
      { ...plain, text: "red", fg: HEX_COLOUR + 0xff0000 },
      { ...plain, text: "both", fg: HEX_COLOUR + 0xff0000, bg: HEX_COLOUR + 0x00ff00 },
      { ...plain, text: "x" },
    ]);
  });
});

describe("stripFormatting", () => {
  it("removes every code and colour argument", () => {
    expect(stripFormatting("\x02bold\x02 \x0304,12col\x03 \x04abcdefhex\x0f \x16\x11\x1e\x1f\x1dend")).toBe("bold col hex end");
  });

  it("keeps digits that are not part of a colour code", () => {
    expect(stripFormatting("\x0312345")).toBe("345");
    expect(stripFormatting("100%")).toBe("100%");
  });
});
