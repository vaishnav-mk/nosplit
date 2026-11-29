import { describe, expect, it } from "vitest";
import { parse } from "@nosplit/protocol";
import { handle } from "../src/irc/handlers/handle.ts";
import { startList } from "../src/irc/handlers/lookups.ts";
import { startWhois } from "../src/irc/handlers/whois.ts";
import { disconnected, findWindow, initialState, STATUS_ID } from "../src/irc/state/state.ts";
import type { ClientState } from "../src/irc/state/types.ts";

function feed(lines: readonly string[], start: ClientState = initialState("me")): ClientState {
  return lines.reduce((state, line) => {
    const msg = parse(line);

    if (!msg) throw new Error(`bad line ${line}`);

    return handle(state, msg, 1000);
  }, start);
}

const texts = (state: ClientState) => findWindow(state, STATUS_ID)?.lines.map((l) => ("text" in l ? l.text : l.kind)) ?? [];

const whois = [
  ":srv 311 me Bob bob host.example * :Bob Smith",
  ":srv 312 me Bob irc.example :nosplit",
  ":srv 313 me Bob :is an IRC operator",
  ":srv 317 me Bob 75 1700000000 :seconds idle, signon time",
  ":srv 319 me Bob :@#a +#b",
  ":srv 319 me Bob :#c",
  ":srv 330 me Bob bobacct :is logged in as",
  ":srv 671 me Bob :is using a secure connection",
  ":srv 301 me Bob :lunch",
  ":srv 276 me Bob :has client certificate fingerprint abc123",
  ":srv 338 me Bob 192.0.2.1 :actually using host",
  ":srv 318 me Bob :End of /WHOIS list.",
];

describe("WHOIS folding", () => {
  it("folds every numeric into one record per nick", () => {
    expect(feed(whois).whois.get("bob")).toEqual({
      nick: "Bob",
      user: "bob",
      host: "host.example",
      realname: "Bob Smith",
      server: "irc.example",
      serverInfo: "nosplit",
      operator: "is an IRC operator",
      account: "bobacct",
      channels: ["@#a", "+#b", "#c"],
      idle: 75,
      signon: 1700000000,
      secure: true,
      away: "lunch",
      certfp: "abc123",
      actually: "192.0.2.1",
      error: "",
      done: true,
      quiet: false,
    });
  });

  it("keeps irssi lines for a typed /whois and none for the GUI's", () => {
    expect(texts(feed(whois))).toContain("Bob [bob@host.example]");
    const quiet = feed(whois, startWhois(initialState("me"), "bob"));
    expect(texts(quiet)).toEqual([]);
    expect(quiet.whois.get("bob")).toMatchObject({ quiet: true, done: true, realname: "Bob Smith" });
  });

  it("starts over on the next WHOIS and fails one in flight on 401", () => {
    const again = feed([":srv 311 me bob b2 h2 * :New", ":srv 318 me bob :End"], feed(whois));
    expect(again.whois.get("bob")).toMatchObject({ user: "b2", channels: [], away: "" });
    const missing = feed([":srv 401 me ghost :No such nick", ":srv 318 me ghost :End"], startWhois(initialState("me"), "ghost"));
    expect(missing.whois.get("ghost")).toMatchObject({ error: "No such nick", done: true });
    expect(texts(missing)).toEqual([]);
  });

  it("lets 301 and 401 from a PRIVMSG update a record but never start one", () => {
    const state = feed([":srv 401 me nobody :No such nick", ":srv 301 me carol :away"]);
    expect(state.whois.size).toBe(0);
    expect(feed([":srv 301 me Bob :back soon"], feed(whois)).whois.get("bob")?.away).toBe("back soon");
  });
});

describe("LIST collection", () => {
  const list = [":srv 321 me Channel :Users Name", ":srv 322 me #small 2 :hi", ":srv 322 me #big 40 :\x02bold\x02 topic", ":srv 323 me :End of /LIST"];

  it("collects 321-323 into state, quietly when the GUI asked", () => {
    const state = feed(list, startList(initialState("me")));
    expect(state.list).toEqual({ entries: [{ name: "#small", users: 2, topic: "hi" }, { name: "#big", users: 40, topic: "\x02bold\x02 topic" }], loading: false, quiet: false });
    expect(texts(state)).toEqual([]);
  });

  it("still prints for a typed /list, and a 322 without 321 starts a fresh list", () => {
    const typed = feed(list);
    expect(typed.list.entries).toHaveLength(2);
    expect(texts(typed).length).toBeGreaterThan(0);
    expect(feed([":srv 322 me #new 1 :x"], typed).list).toMatchObject({ entries: [{ name: "#new" }], loading: true });
  });
});

describe("MONITOR state", () => {
  it("tracks online, offline and a full list, quietly, and forgets it on a drop", () => {
    const state = feed([":srv 730 me :Bob!b@h,carol!c@h", ":srv 731 me :dave", ":srv 731 me :carol", ":srv 734 me 100 eve,frank :Monitor list is full."]);
    expect([...state.monitor.values()]).toEqual([
      { nick: "Bob", presence: "online" },
      { nick: "carol", presence: "offline" },
      { nick: "dave", presence: "offline" },
      { nick: "eve", presence: "full" },
      { nick: "frank", presence: "full" },
    ]);
    expect(texts(state)).toEqual(["100 eve,frank Monitor list is full."]);
    expect(disconnected(state, "reconnecting", "gone", 0).monitor.size).toBe(0);
  });
});

describe("members", () => {
  it("keeps user@host from userhost-in-names and JOIN", () => {
    const state = feed([":srv 001 me :hi", ":me!u@h JOIN #c", ":srv 353 me = #c :@alice!a@a.example me", ":srv 366 me #c :End", ":bob!b@b.example JOIN #c"]);
    const members = findWindow(state, "#c")?.members;
    expect([members?.get("alice")?.userhost, members?.get("bob")?.userhost, members?.get("me")?.userhost]).toEqual(["a@a.example", "b@b.example", ""]);
  });
});
