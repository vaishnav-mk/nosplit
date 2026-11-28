import { describe, expect, it } from "vitest";
import { formatCtcp, parseCtcp } from "../src/index.ts";

describe("ctcp", () => {
  it.each([
    ["\x01ACTION waves\x01", { command: "ACTION", text: "waves" }],
    ["\x01ACTION waves", { command: "ACTION", text: "waves" }],
    ["\x01VERSION\x01", { command: "VERSION", text: "" }],
    ["\x01PING 123 456\x01", { command: "PING", text: "123 456" }],
  ])("parses %j", (text, ctcp) => {
    expect(parseCtcp(text)).toEqual(ctcp);
  });

  it.each(["hello", "", "\x01", "\x01\x01", "\x01 x\x01"])("rejects %j", (text) => {
    expect(parseCtcp(text)).toBeNull();
  });

  it("formats with and without text", () => {
    expect(formatCtcp({ command: "ACTION", text: "waves" })).toBe("\x01ACTION waves\x01");
    expect(formatCtcp({ command: "VERSION", text: "" })).toBe("\x01VERSION\x01");
  });
});
