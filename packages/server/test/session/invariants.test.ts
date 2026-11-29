import { InvariantError } from "@nosplit/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SessionState, Step } from "../../src/session/core/state.ts";
import { register, settle, TestNetwork } from "../support/network.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a broken invariant", () => {
  it("throws InvariantError when a registered session has no nick", () => {
    const state = new SessionState("sid1", "cloaked.test");

    state.step = Step.Registered;
    expect(() => state.registeredUser).toThrow(InvariantError);
  });

  it("in a command is logged with sid and command and answered 263", async () => {
    const client = new TestNetwork().connect();

    await register(client, "alice");

    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);

    client.session.state.nick = null;
    client.transport.input("AWAY :lunch");
    await settle();

    expect(client.transport.take()).toEqual([":irc.test 263 * AWAY :Please wait a while and try again."]);
    expect(logged.mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual({
      event: "command_failed",
      sid: client.sid,
      command: "AWAY",
      error: "InvariantError: a registered session has a nick",
    });
  });

  it("in an event is logged with sid and kind, and the session and the sender keep going", async () => {
    const network = new TestNetwork();
    const alice = network.connect();
    const bob = network.connect();

    await register(alice, "alice");
    await register(bob, "bob");
    alice.transport.input("JOIN #room");
    bob.transport.input("JOIN #room");
    await settle();
    alice.transport.take();
    bob.transport.take();

    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);

    vi.spyOn(bob.session.state, "seen").mockImplementation(() => {
      throw new InvariantError("seen broke");
    });
    alice.transport.input("PRIVMSG #room :hi");
    await settle();

    expect(alice.transport.take()).toEqual([]);
    expect(logged.mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual({ event: "event_failed", sid: bob.sid, kind: "message", error: "InvariantError: seen broke" });

    bob.transport.input("PING x");
    await settle();
    expect(bob.transport.take()).toEqual([":irc.test PONG irc.test x"]);
  });
});
