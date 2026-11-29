import { describe, expect, it } from "vitest";
import { rejoinOrder, restoreWindows } from "../src/irc/client/restore.ts";
import { activeWindow, initialState } from "../src/irc/state/state.ts";
import { WindowKind } from "../src/irc/state/types.ts";
import { loadSession } from "../src/ui/session.ts";

const storage = (value: string | null) => ({ getItem: () => value });
const saved = { url: "wss://example.test/irc", nick: "alice", windows: ["#a", "bob", "#b", "#c"], channels: ["#a", "#b", "#c"], active: "#b" };

describe("restoring after a refresh", () => {
  it("rejoins the active channel last, so it ends up focused", () => {
    expect(rejoinOrder(saved)).toEqual(["#a", "#c", "#b"]);
    expect(rejoinOrder(undefined)).toEqual([]);
  });

  it("reopens every window in its old order and focuses the active one", () => {
    const state = restoreWindows(initialState("alice"), { ...saved, active: "bob" });

    expect(state.windows.map((w) => [w.kind, w.name])).toEqual([
      [WindowKind.Status, "status"],
      [WindowKind.Channel, "#a"],
      [WindowKind.Query, "bob"],
      [WindowKind.Channel, "#b"],
      [WindowKind.Channel, "#c"],
    ]);
    expect(activeWindow(state).name).toBe("bob");
  });

  it("loads only a session that checks out", () => {
    expect(loadSession(storage(JSON.stringify(saved)))).toEqual(saved);
    expect(loadSession(storage(null))).toBeNull();
    expect(loadSession(storage("{not json"))).toBeNull();
    expect(loadSession(storage(JSON.stringify({ ...saved, url: "javascript:alert(1)" })))).toBeNull();
    expect(loadSession(storage(JSON.stringify({ ...saved, nick: "#bad" })))).toBeNull();
    expect(loadSession(storage(JSON.stringify({ ...saved, channels: "#a" })))).toBeNull();
  });
});
