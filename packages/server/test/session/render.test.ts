import { format } from "@nosplit/protocol";
import { describe, expect, it } from "vitest";

import { renderEvent } from "../../src/session/output/render.ts";
import type { ClientView } from "../../src/session/output/renderers.ts";
import type { NetworkEvent, User } from "../../src/wire/events.ts";

const alice: User = { nick: "alice", user: "~a", host: "h.test", realname: "Alice A", account: null };
const at = Date.UTC(2026, 10, 29, 12, 0, 0);
const view = (sid: string, ...caps: string[]): ClientView => ({ sid, nick: "bob", caps: new Set(caps), server: "irc.test" });

const line = (client: ClientView, event: NetworkEvent) => {
  const rendered = renderEvent(client, event);

  return rendered === null ? null : format(rendered);
};

describe("renderEvent", () => {
  const join: NetworkEvent = { kind: "join", id: "j1", at, sid: "a", from: alice, channel: "#c", modes: "", relay: "r" };

  const chat: NetworkEvent = {
    kind: "message",
    id: "m1",
    at,
    sid: "a",
    from: alice,
    command: "PRIVMSG",
    target: "#c",
    text: "hi there",
    tags: [["+draft/react", "x"]],
  };

  it("shapes JOIN by extended-join", () => {
    expect(line(view("b"), join)).toBe(":alice!~a@h.test JOIN #c");
    expect(line(view("b", "extended-join"), join)).toBe(":alice!~a@h.test JOIN #c * :Alice A");
  });

  it("adds time with server-time, msgid and client tags with message-tags", () => {
    expect(line(view("b"), chat)).toBe(":alice!~a@h.test PRIVMSG #c :hi there");
    expect(line(view("b", "server-time"), chat)).toBe("@time=2026-11-29T12:00:00.000Z :alice!~a@h.test PRIVMSG #c :hi there");
    expect(line(view("b", "message-tags"), chat)).toBe("@+draft/react=x;msgid=m1 :alice!~a@h.test PRIVMSG #c :hi there");
  });

  it("echoes the sender's own message only with echo-message", () => {
    expect(line(view("a"), chat)).toBeNull();
    expect(line(view("a", "echo-message"), chat)).toBe(":alice!~a@h.test PRIVMSG #c :hi there");
  });

  it("shows a DM to its recipient under the recipient's current nick", () => {
    const dm: NetworkEvent = { ...chat, target: "BOB", tags: [] };

    expect(line(view("b"), dm)).toBe(":alice!~a@h.test PRIVMSG bob :hi there");
    expect(line(view("a", "echo-message"), dm)).toBe(":alice!~a@h.test PRIVMSG BOB :hi there");
  });
});
