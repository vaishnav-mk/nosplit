import { describe, expect, it } from "vitest";
import { parse } from "@nosplit/protocol";
import { handle } from "../src/irc/handlers/handle.ts";
import { applyHistory } from "../src/irc/handlers/history.ts";
import { findWindow, initialState } from "../src/irc/state/state.ts";
import type { ClientState } from "../src/irc/state/types.ts";

function feed(lines: readonly string[], start: ClientState): ClientState {
  return lines.reduce((state, line) => {
    const msg = parse(line);

    if (!msg) throw new Error(`bad line ${line}`);

    return handle(state, msg, 1000);
  }, start);
}

describe("chathistory merge", () => {
  it("puts history before live lines without reordering them by clock", () => {
    // The JOIN carries the server's clock (2 s), the NAMES box the browser's (1 s): skew must not swap them.
    const state = feed(
      [
        ":srv 001 me :Welcome",
        "@time=1970-01-01T00:00:02.000Z :me!u@h JOIN #chan",
        ":srv 353 me = #chan :me",
        ":srv 366 me #chan :End of /NAMES list.",
      ],
      initialState("me"),
    );

    const old = parse("@time=1970-01-01T00:00:00.500Z;msgid=a1 :alice!a@h PRIVMSG #chan :earlier");

    if (!old) throw new Error("bad history line");

    const merged = applyHistory(state, "#chan", [old], 1000);

    expect(findWindow(merged, "#chan")?.lines.map((line) => line.kind)).toEqual(["message", "join", "names"]);
  });
});
