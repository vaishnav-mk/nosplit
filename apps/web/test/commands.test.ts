import { describe, expect, it } from "vitest";
import { runInput, type CommandContext } from "../src/irc/input/commands.ts";
import { initialState } from "../src/irc/state/state.ts";
import type { IrcWindow } from "../src/irc/state/types.ts";

const status = initialState("me").windows[0];
const channel: IrcWindow | undefined = status && { ...status, id: "#nosplit", name: "#nosplit", kind: "channel", joined: true };

const ctx = (w: IrcWindow | undefined): CommandContext => {
  if (!w) throw new Error("no window");

  return { window: w, chantypes: "#" };
};

describe("runInput", () => {
  it("sends plain text to the current channel, and refuses it in status", () => {
    expect(runInput("hello there", ctx(channel))).toEqual([{ kind: "say", target: "#nosplit", text: "hello there", action: false }]);
    expect(runInput("//join", ctx(channel))).toEqual([{ kind: "say", target: "#nosplit", text: "/join", action: false }]);
    expect(runInput("hello", ctx(status))[0]?.kind).toBe("error");
  });

  it("formats commands with the protocol formatter", () => {
    const lines = (input: string, w = channel) => runInput(input, ctx(w)).map((e) => (e.kind === "send" ? e.line : e.kind));
    expect(lines("/join nosplit,#b key")).toEqual(["JOIN nosplit,#b key".replace("nosplit", "#nosplit")]);
    expect(lines("/part bye now")).toEqual(["PART #nosplit :bye now"]);
    expect(lines("/topic new topic")).toEqual(["TOPIC #nosplit :new topic"]);
    expect(lines("/mode +o bob")).toEqual(["MODE #nosplit +o bob"]);
    expect(lines("/kick bob too loud")).toEqual(["KICK #nosplit bob :too loud"]);
    expect(lines("/away")).toEqual(["AWAY"]);
    expect(lines("/raw PRIVMSG x :y")).toEqual(["PRIVMSG x :y"]);
    expect(lines("/close")).toEqual(["PART #nosplit", "close"]);
    expect(lines("/topic")).toEqual(["TOPIC #nosplit"]);
    expect(lines("/part")).toEqual(["PART #nosplit"]);
  });

  it("opens queries and sends actions", () => {
    expect(runInput("/query bob hi", ctx(status))).toEqual([
      { kind: "open", name: "bob" },
      { kind: "say", target: "bob", text: "hi", action: false },
    ]);
    expect(runInput("/me waves", ctx(channel))).toEqual([{ kind: "say", target: "#nosplit", text: "waves", action: true }]);
  });
});
