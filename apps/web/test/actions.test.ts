import { describe, expect, it } from "vitest";
import { parse } from "@nosplit/protocol";
import { handle } from "../src/irc/handlers/handle.ts";
import { actionLine, banMask, browseChannels, canModerate, canSetTopic, hasName, memberActions, toggleName } from "../src/irc/state/actions.ts";
import { findWindow, initialState } from "../src/irc/state/state.ts";
import type { ClientState, IrcWindow, Member } from "../src/irc/state/types.ts";

function feed(lines: readonly string[]): ClientState {
  return lines.reduce((state, line) => {
    const msg = parse(line);

    if (!msg) throw new Error(`bad line ${line}`);

    return handle(state, msg, 1000);
  }, initialState("me"));
}

function channel(ourPrefix: string, modes: string): [ClientState, IrcWindow] {
  const state = feed([":srv 001 me :hi", ":me!u@h JOIN #c", `:srv 353 me = #c :${ourPrefix}me +bob!b@b.example carol`, ":srv 366 me #c :End", `:srv 324 me #c ${modes}`]);
  const w = findWindow(state, "#c");

  if (!w) throw new Error("no #c");

  return [state, w];
}

const member = (w: IrcWindow, key: string): Member => {
  const m = w.members.get(key);

  if (!m) throw new Error(`no ${key}`);

  return m;
};

describe("member actions", () => {
  it("offers moderation only to ops, flipping op and voice to match the member", () => {
    const [opState, opWin] = channel("@", "+nt");
    expect(canModerate(opState, opWin)).toBe(true);
    expect(memberActions(opState, opWin, member(opWin, "bob"))).toEqual(["op", "devoice", "kick", "ban"]);
    const [plain, plainWin] = channel("", "+nt");
    expect(memberActions(plain, plainWin, member(plainWin, "bob"))).toEqual([]);
  });

  it("builds MODE, KICK and ban lines", () => {
    const [state, w] = channel("@", "+nt");

    const bob = member(w, "bob"),
      carol = member(w, "carol");

    expect(actionLine(state, w, bob, "op", "")).toBe("MODE #c +o bob");
    expect(actionLine(state, w, bob, "devoice", "")).toBe("MODE #c -v bob");
    expect(actionLine(state, w, bob, "kick", "  ")).toBe("KICK #c bob");
    expect(actionLine(state, w, bob, "kick", "be nice")).toBe("KICK #c bob :be nice");
    expect(actionLine(state, w, bob, "ban", "")).toBe("MODE #c +b *!*@b.example");
    expect(banMask(carol)).toBe("carol!*@*");
  });

  it("lets anyone set the topic on -t, only ops on +t", () => {
    const [opState, opWin] = channel("@", "+nt");
    const [plain, plainWin] = channel("", "+nt");
    const [open, openWin] = channel("", "+n");
    expect([canSetTopic(opState, opWin), canSetTopic(plain, plainWin), canSetTopic(open, openWin)]).toEqual([true, false, true]);
  });
});

describe("channel browser", () => {
  const entries = [
    { name: "#small", users: 2, topic: "cats" },
    { name: "#big", users: 40, topic: "\x02Dogs\x02 and cats" },
    { name: "#mid", users: 9, topic: "" },
  ];

  it("sorts by users and filters on name or plain topic", () => {
    expect(browseChannels(entries, "").map((e) => e.name)).toEqual(["#big", "#mid", "#small"]);
    expect(browseChannels(entries, " CATS ").map((e) => e.name)).toEqual(["#big", "#small"]);
    expect(browseChannels(entries, "dogs").map((e) => e.name)).toEqual(["#big"]);
    expect(browseChannels(entries, "mi").map((e) => e.name)).toEqual(["#mid"]);
  });
});

describe("saved name lists", () => {
  it("toggles names casefolded", () => {
    const state = initialState("me");
    expect(toggleName(state, ["#A", "#b"], "#a")).toEqual(["#b"]);
    expect(toggleName(state, ["#b"], "#c")).toEqual(["#b", "#c"]);
    expect(hasName(state, ["Bob"], "bob")).toBe(true);
  });
});
