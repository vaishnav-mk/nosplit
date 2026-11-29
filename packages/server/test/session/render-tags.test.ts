import { format } from "@nosplit/protocol";
import { describe, expect, it } from "vitest";

import { msgidOf } from "../../src/session/output/msgid.ts";
import { renderEvent } from "../../src/session/output/render.ts";
import type { ClientView } from "../../src/session/output/renderers.ts";
import type { NetworkEvent, User } from "../../src/wire/events.ts";

const alice: User = { nick: "alice", user: "~a", host: "h.test", realname: "Alice", account: "alice" };
const view = (...caps: string[]): ClientView => ({ sid: "b", nick: "bob", caps: new Set(caps), server: "irc.test" });

const line = (client: ClientView, event: NetworkEvent) => {
  const rendered = renderEvent(client, event);

  return rendered === null ? null : format(rendered);
};

describe("ircv3 tags", () => {
  const join: NetworkEvent = { kind: "join", id: "j1", at: 0, sid: "a", from: alice, channel: "#c", modes: "", relay: "r" };
  const tagmsg: NetworkEvent = { kind: "message", id: "t1", at: 0, sid: "a", from: alice, command: "TAGMSG", target: "#c", text: "", tags: [["+typing", "active"]] };

  it("puts msgid on every relayed event and account with account-tag", () => {
    expect(line(view("message-tags", "account-tag"), join)).toBe(`@msgid=${msgidOf("j1")};account=alice :alice!~a@h.test JOIN #c`);
    expect(line(view(), join)).toBe(":alice!~a@h.test JOIN #c");
  });

  it("shows TAGMSG only to message-tags clients", () => {
    expect(line(view("message-tags"), tagmsg)).toBe("@+typing=active;msgid=t1 :alice!~a@h.test TAGMSG #c");
    expect(line(view("server-time"), tagmsg)).toBeNull();
  });

  it("renders MONITOR notices as numerics without tags", () => {
    const online: NetworkEvent = { kind: "monitor", id: "m", at: 0, sid: "a", from: alice, online: true };

    expect(line(view("server-time", "message-tags"), online)).toBe(":irc.test 730 bob alice");
    expect(line(view(), { ...online, online: false })).toBe(":irc.test 731 bob alice");
  });
});
