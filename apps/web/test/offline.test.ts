import { describe, expect, it } from "vitest";
import { Offline, offlineCommand } from "../src/classic/offline.ts";

const URL = "wss://example.test/irc";

describe("status window before connecting", () => {
  it("connects to the default server, or the one given", () => {
    expect(offlineCommand("/connect", URL)).toEqual({ kind: Offline.Connect, url: URL });
    expect(offlineCommand("/SERVER ws://localhost:8787/irc", URL)).toEqual({ kind: Offline.Connect, url: "ws://localhost:8787/irc" });
  });

  it("refuses servers a browser can't reach", () => {
    expect(offlineCommand("/connect nosplit.vaishnav.one 6667", URL)).toMatchObject({ kind: Offline.Say, error: true });
  });

  it("sets a valid nick and rejects a bad one", () => {
    expect(offlineCommand("/nick alice", URL)).toEqual({ kind: Offline.Nick, nick: "alice" });
    expect(offlineCommand("/nick #bad", URL)).toEqual({ kind: Offline.Say, text: "#bad Erroneous Nickname", error: true });
    expect(offlineCommand("/nick", URL)).toMatchObject({ kind: Offline.Say, error: true });
  });

  it("answers text and unknown commands like irssi", () => {
    expect(offlineCommand("hello", URL)).toEqual({ kind: Offline.Say, text: "Not connected to server", error: true });
    expect(offlineCommand("/join #x", URL)).toEqual({ kind: Offline.Say, text: "Not connected to server", error: true });
    expect(offlineCommand("/frobnicate", URL)).toEqual({ kind: Offline.Say, text: "Unknown command: frobnicate", error: true });
    expect(offlineCommand("/help", URL)).toMatchObject({ kind: Offline.Say, text: expect.stringContaining("/connect /server /join /part") });
    expect(offlineCommand("/skin", URL)).toEqual({ kind: Offline.Skin });
  });
});
