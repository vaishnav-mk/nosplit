import { describe, expect, it } from "vitest";
import { parse } from "@nosplit/protocol";
import { handle } from "../src/irc/handlers/handle.ts";
import { sortMembers } from "../src/irc/state/members.ts";
import { findWindow, initialState } from "../src/irc/state/state.ts";
import type { ClientState } from "../src/irc/state/types.ts";

function feed(lines: readonly string[], start: ClientState = initialState("me")): ClientState {
  return lines.reduce((state, line) => {
    const msg = parse(line);

    if (!msg) throw new Error(`bad line ${line}`);

    return handle(state, msg, 1000);
  }, start);
}

const joined = [
  ":srv 001 me :Welcome",
  ":srv 005 me PREFIX=(ov)@+ CHANTYPES=# CASEMAPPING=ascii :are supported",
  ":me!u@h JOIN #Chan",
  ":srv 353 me = #Chan :@alice +bob!b@h me",
  ":srv 366 me #Chan :End of /NAMES list.",
];

describe("handle", () => {
  it("opens and focuses a channel on our join and fills the nick list", () => {
    const state = feed(joined);
    const w = findWindow(state, "#chan");
    expect(state.active).toBe("#chan");
    expect(w && sortMembers(state.server, w.members.values()).map((m) => m.prefixes + m.nick)).toEqual(["@alice", "+bob", "me"]);
    expect(w?.lines.map((l) => l.kind)).toEqual(["join", "names"]);
    expect(w?.lines[1]).toMatchObject({ total: "Total of 3 nicks [1 ops, 0 halfops, 1 voices, 1 normal]" });
  });

  it("counts unread and highlights only in inactive windows", () => {
    const state = feed([...joined, ":me!u@h JOIN #other", ":alice!a@h PRIVMSG #Chan :hi", ":alice!a@h PRIVMSG #chan :hey ME!"]);
    const w = findWindow(state, "#chan");
    expect([w?.unread, w?.highlights, w?.activity]).toEqual([2, 1, 3]);
    expect(w?.lines.at(-1)).toMatchObject({ kind: "message", nick: "alice", prefix: "@", highlight: true });
  });

  it("tracks modes, nick changes, away, parts and quits", () => {
    const state = feed([
      ...joined,
      ":srv 324 me #chan +nt",
      ":alice!a@h MODE #chan +o-v+l bob bob 10",
      ":bob!b@h NICK robert",
      ":robert!b@h AWAY :lunch",
      ":alice!a@h PART #chan :bye",
    ]);

    const w = findWindow(state, "#chan");
    expect(w?.modes).toBe("ntl");
    expect([...(w?.members.values() ?? [])]).toEqual([
      { nick: "me", prefixes: "", away: false, userhost: "" },
      { nick: "robert", prefixes: "@", away: true, userhost: "b@h" },
    ]);
    const after = feed([":robert!b@h QUIT :gone", ":me!u@h PART #chan"], state);
    expect(findWindow(after, "#chan")).toBeUndefined();
  });

  it("routes private messages to a query window and uses server-time", () => {
    const state = feed([...joined, "@time=2026-01-02T03:04:05.000Z :carol!c@h PRIVMSG me :psst"]);
    const w = findWindow(state, "carol");
    expect(w?.kind).toBe("query");
    expect(w?.highlights).toBe(1);
    expect(w?.lines[0]?.time).toBe(Date.parse("2026-01-02T03:04:05.000Z"));
  });
});

describe("activity", () => {
  it("does not mark our own echoed messages as activity", () => {
    const state = feed([...joined, ":me!u@h JOIN #other", ":me!u@h PRIVMSG #chan :echo", ":me!u@h PRIVMSG friend :hi"]);
    expect(findWindow(state, "#chan")?.activity).toBe(0);
    expect(findWindow(state, "friend")?.activity).toBe(0);
  });
});
