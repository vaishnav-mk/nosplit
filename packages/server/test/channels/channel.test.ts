import { describe, expect, it } from "vitest";

import { register, settle, TestNetwork } from "../support/network.ts";

async function pair(capsA: readonly string[] = [], capsB: readonly string[] = []) {
  const network = new TestNetwork();
  const a = network.connect();
  const b = network.connect();

  await register(a, "alice", capsA);
  await register(b, "bob", capsB);
  a.transport.input("JOIN #room");
  await settle();
  b.transport.input("JOIN #room");
  await settle();
  a.transport.take();
  b.transport.take();

  return { network, a, b };
}

describe("JOIN and NAMES", () => {
  it("gives the first joiner ops and lists members", async () => {
    const network = new TestNetwork();
    const a = network.connect();

    await register(a, "alice");
    a.transport.input("JOIN #Room");
    await settle();
    expect(a.transport.take()).toEqual([
      ":alice!~alice@cloaked.test JOIN #Room",
      ":irc.test 353 alice = #Room @alice",
      ":irc.test 366 alice #Room :End of /NAMES list",
    ]);
  });

  it("renders NAMES per client caps", async () => {
    const { b } = await pair([], ["multi-prefix", "userhost-in-names"]);

    b.transport.input("NAMES #room");
    await settle();
    expect(b.transport.take()[0]).toBe(":irc.test 353 bob = #room :@alice!~alice@cloaked.test bob!~bob@cloaked.test");
  });

  it("rejects invalid names and parts everything on JOIN 0", async () => {
    const { a, b } = await pair();

    a.transport.input("JOIN bad", "JOIN 0");
    await settle();
    expect(a.transport.take()).toEqual([":irc.test 403 alice bad :No such channel", ":alice!~alice@cloaked.test PART #room"]);
    expect(b.transport.take()).toEqual([":alice!~alice@cloaked.test PART #room"]);
  });
});

describe("PRIVMSG and NOTICE", () => {
  it("delivers to other members, echoing only with echo-message", async () => {
    const { a, b } = await pair(["echo-message"]);

    a.transport.input("PRIVMSG #room :hi all");
    b.transport.input("PRIVMSG #room :hi alice");
    await settle();
    expect(a.transport.take()).toEqual([":alice!~alice@cloaked.test PRIVMSG #room :hi all", ":bob!~bob@cloaked.test PRIVMSG #room :hi alice"]);
    expect(b.transport.take()).toEqual([":alice!~alice@cloaked.test PRIVMSG #room :hi all"]);
  });

  it("sends DMs to several targets and reports missing ones", async () => {
    const { a, b } = await pair();

    a.transport.input("PRIVMSG BOB,nobody :psst");
    await settle();
    expect(b.transport.take()).toEqual([":alice!~alice@cloaked.test PRIVMSG bob psst"]);
    expect(a.transport.take()).toEqual([":irc.test 401 alice nobody :No such nick/channel"]);
  });

  it("answers 411, 412, 403 and 404, but never for NOTICE", async () => {
    const network = new TestNetwork();
    const { a } = await pair();
    const c = network.connect();

    await register(c, "carol");
    c.transport.input("PRIVMSG", "PRIVMSG #room", "PRIVMSG #nowhere :x", "NOTICE #nowhere :x", "NOTICE nobody :x");
    await settle();
    expect(c.transport.take()).toEqual([
      ":irc.test 411 carol :No recipient given (PRIVMSG)",
      ":irc.test 412 carol :No text to send",
      ":irc.test 403 carol #nowhere :No such channel",
    ]);
    expect(a.transport.take()).toEqual([]);
  });

  it("refuses outside messages to +n channels with 404", async () => {
    const { network } = await pair();
    const c = network.connect();

    await register(c, "carol");
    c.transport.input("PRIVMSG #room :let me in");
    await settle();
    expect(c.transport.take()).toEqual([":irc.test 404 carol #room :Cannot send to channel"]);
  });
});

describe("TOPIC, PART, NICK, QUIT", () => {
  it("sets and reads topics, with +t enforced", async () => {
    const { a, b } = await pair();

    b.transport.input("TOPIC #room :mine now");
    a.transport.input("TOPIC #room", "TOPIC #room :welcome");
    await settle();
    expect(b.transport.take()).toEqual([
      ":irc.test 482 bob #room :You're not channel operator",
      ":alice!~alice@cloaked.test TOPIC #room welcome",
    ]);
    expect(a.transport.take()).toEqual([":irc.test 331 alice #room :No topic is set", ":alice!~alice@cloaked.test TOPIC #room welcome"]);

    b.transport.input("TOPIC #room");
    await settle();
    expect(b.transport.take()).toEqual([":irc.test 332 bob #room welcome", expect.stringMatching(/^:irc\.test 333 bob #room alice!~alice@cloaked\.test \d+$/)]);
  });

  it("parts with a reason and answers 442 and 403", async () => {
    const { a, b } = await pair();

    b.transport.input("PART #room :later", "PART #room", "PART #nowhere");
    await settle();
    expect(b.transport.take()).toEqual([
      ":bob!~bob@cloaked.test PART #room later",
      ":irc.test 442 bob #room :You're not on that channel",
      ":irc.test 403 bob #nowhere :No such channel",
    ]);
    expect(a.transport.take()).toEqual([":bob!~bob@cloaked.test PART #room later"]);
  });

  it("shows a nick change and a quit once, even across shared channels", async () => {
    const { a, b } = await pair();

    a.transport.input("JOIN #second");
    b.transport.input("JOIN #second");
    await settle();
    a.transport.take();
    b.transport.input("NICK robert", "QUIT :bye");
    await settle();
    expect(a.transport.take()).toEqual([":bob!~bob@cloaked.test NICK robert", ":robert!~bob@cloaked.test QUIT :Quit: bye"]);
  });
});
