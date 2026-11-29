import { Casemapping } from "@nosplit/protocol";
import { describe, expect, it, vi } from "vitest";
import { IrcClient } from "../src/irc/client/client.ts";
import type { Socket } from "../src/irc/client/connection.ts";
import { commaLines, connectLines } from "../src/irc/client/connect.ts";
import { rejoinOrder } from "../src/irc/client/restore.ts";
import { ListPref, loadList } from "../src/ui/prefs.ts";

class FakeSocket implements Socket {
  sent: readonly string[] = [];
  binaryType: BinaryType = "blob";
  readyState = 1;
  onopen: Socket["onopen"] = null;
  onmessage: Socket["onmessage"] = null;
  onclose: Socket["onclose"] = null;
  send(data: string): void {
    this.sent = [...this.sent, data];
  }
  close(): void {
    this.readyState = 3;
  }
  receive(...lines: string[]): void {
    for (const data of lines) this.onmessage?.(new MessageEvent("message", { data }));
  }
}

const restore = { windows: ["#a", "bob", "#b"], channels: ["#a", "#b"], active: "#b" };
const casemapping = Casemapping.Ascii;

describe("favourites and buddies on connect", () => {
  it("joins favourites not already rejoining first, so the active channel still joins last", () => {
    const lines = connectLines({ rejoin: rejoinOrder(restore), favourites: ["#B", "#fav", "#fav", "#A"], buddies: ["carol", "dave"], casemapping });
    expect(lines).toEqual(["JOIN #fav,#a,#b", "MONITOR + carol,dave"]);
  });

  it("sends nothing without anything to join or watch", () => {
    expect(connectLines({ rejoin: [], favourites: [], buddies: [], casemapping })).toEqual([]);
  });

  it("splits long lists under the line limit", () => {
    const nicks = Array.from({ length: 100 }, (_, i) => `buddy${String(i).padStart(3, "0")}`);
    const lines = commaLines("MONITOR + ", nicks);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => l.length <= 400)).toBe(true);
    expect(lines.flatMap((l) => l.slice("MONITOR + ".length).split(","))).toEqual(nicks);
  });

  it("reads the lists on every connect, after the restore's rejoin", () => {
    vi.useFakeTimers();
    const socket = new FakeSocket();
    let favourites = ["#fav"];
    const client = new IrcClient({ url: "ws://t", nick: "me", realname: "Me", sasl: null, restore, favourites: () => favourites, buddies: () => ["bob"] }, () => socket);
    client.start();
    socket.onopen?.(new Event("open"));
    socket.receive(":srv 001 me :hi", ":me!u@h JOIN #fav");
    expect(socket.sent.slice(-3, -1)).toEqual(["JOIN #fav,#a,#b", "MONITOR + bob"]);
    favourites = ["#fav", "#new"];
    socket.onclose?.(new CloseEvent("close", { reason: "drop" }));
    vi.advanceTimersByTime(60_000);
    socket.onopen?.(new Event("open"));
    socket.receive(":srv 001 me :hi");
    expect(socket.sent.slice(-2)).toEqual(["JOIN #new,#fav", "MONITOR + bob"]);
    vi.useRealTimers();
  });
});

describe("saved lists", () => {
  it("drops entries that don't check out and ignores junk", () => {
    expect(loadList(ListPref.Favourites, JSON.stringify(["#ok", "nochan", "#bad name", 3]))).toEqual([]);
    expect(loadList(ListPref.Favourites, JSON.stringify(["#ok", "nochan", "#bad name"]))).toEqual(["#ok"]);
    expect(loadList(ListPref.Buddies, JSON.stringify(["bob", "#chan", "a b"]))).toEqual(["bob"]);
    expect(loadList(ListPref.Buddies, "{nope")).toEqual([]);
    expect(loadList(ListPref.Buddies, null)).toEqual([]);
  });
});
