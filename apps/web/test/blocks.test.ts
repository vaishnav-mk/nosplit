import { describe, expect, it } from "vitest";
import { toBlocks } from "../src/kumo/messages/blocks.ts";
import { presenceText } from "../src/kumo/messages/eventText.ts";
import type { Line } from "../src/irc/state/types.ts";

const join = (nick: string, id: number): Line => ({ kind: "join", nick, userhost: "", channel: "#c", id, time: id });
const part = (nick: string, id: number): Line => ({ kind: "part", nick, userhost: "", channel: "#c", reason: "", id, time: id });
const say = (nick: string, id: number): Line => ({ kind: "message", nick, prefix: "", text: "hi", self: false, highlight: false, msgid: "", id, time: id });

describe("toBlocks", () => {
  it("folds runs of joins and parts, leaving single events alone", () => {
    const blocks = toBlocks([join("a", 1), say("a", 2), join("b", 3), join("c", 4), part("d", 5), part("b", 6), say("c", 7), part("c", 8)]);
    expect(blocks.map((b) => b.kind)).toEqual(["event", "group", "presence", "group", "event"]);
    const run = blocks[2];
    expect(run?.kind === "presence" && presenceText(run.lines)).toBe("b joined and left, c joined, d left");
  });

  it("summarises long runs with a count", () => {
    const lines = ["a", "b", "c", "d", "e"].map((nick, i) => join(nick, i));
    expect(presenceText(lines.flatMap((l) => (l.kind === "join" ? [l] : [])))).toBe("a, b and 3 others joined");
  });
});

describe("info replies", () => {
  it("merges info lines that arrive together into one row", () => {
    const info = (text: string, id: number): Line => ({ kind: "info", text, id, time: id });
    const blocks = toBlocks([info("bob [b@h]", 1), info(" ircname  : Bob", 2), info("later", 5000)]);
    expect(blocks.map((b) => (b.kind === "event" && b.line.kind === "info" ? b.line.text : b.kind))).toEqual(["bob [b@h]\n ircname  : Bob", "later"]);
  });
});
