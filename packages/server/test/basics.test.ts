import { describe, expect, it } from "vitest";

import { Replica } from "../src/objects/relay/replica.ts";
import { register, settle, TestNetwork } from "./support/network.ts";

async function pair() {
  const network = new TestNetwork();
  const a = network.connect();
  const b = network.connect();

  await register(a, "alice");
  await register(b, "bob");
  a.transport.input("JOIN #room");
  await settle();
  b.transport.input("JOIN #room");
  await settle();
  a.transport.take();
  b.transport.take();

  return { network, a, b };
}

describe("registration", () => {
  it("refuses USER with an empty username or realname", async () => {
    const client = new TestNetwork().connect();

    client.transport.input("NICK foo", "USER foo * * :", "USER  * * :real");
    await settle();
    expect(client.transport.take()).toEqual([":irc.test 461 * USER :Not enough parameters", ":irc.test 461 * USER :Not enough parameters"]);
  });

  it("uses * as the target until registered, even after NICK", async () => {
    const client = new TestNetwork().connect();

    client.transport.input("CAP LS 302", "NICK foo", "CAP REQ :server-time", "USER foo * * :");
    await settle();
    expect(client.transport.take().slice(1)).toEqual([":irc.test CAP * ACK server-time", ":irc.test 461 * USER :Not enough parameters"]);
  });

  it("takes a nick whose holder quits within the ghost window", async () => {
    const network = new TestNetwork();
    const ghost = network.connect();

    await register(ghost, "carol");

    const next = network.connect();

    next.transport.input("NICK carol", "USER carol * * :real");
    await settle();
    ghost.transport.input("QUIT");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(next.transport.take()[0]).toBe(":irc.test 001 carol :Welcome to the testnet IRC Network carol!~carol@cloaked.test");
  });

  it("rejects invalid UTF-8 with FAIL INVALID_UTF8", async () => {
    const client = new TestNetwork().connect();

    client.transport.input("USER u * * :i\uFFFDrc");
    await settle();
    expect(client.transport.take()).toEqual([":irc.test FAIL USER INVALID_UTF8 :Message rejected for containing invalid UTF-8"]);
  });

  it("advertises UTF8ONLY and TARGMAX", async () => {
    const client = new TestNetwork().connect();

    client.transport.input("NICK foo", "USER foo * * :real");
    await settle();

    const isupport = client.transport.take().filter((line) => line.includes(" 005 ")).join(" ");

    expect(isupport).toContain(" UTF8ONLY ");
    expect(isupport).toMatch(/ TARGMAX=\S*NAMES:,\S*PRIVMSG:4/);
  });
});

describe("QUIT", () => {
  it("echoes the quit, tells the channel, then sends ERROR", async () => {
    const { a, b } = await pair();

    b.transport.input("QUIT :bye now");
    await settle();
    expect(b.transport.take()).toEqual([":bob!~bob@cloaked.test QUIT :Quit: bye now", "ERROR :Closing Link: cloaked.test (Quit: bye now)"]);
    expect(a.transport.take()).toEqual([":bob!~bob@cloaked.test QUIT :Quit: bye now"]);
  });
});

describe("PRIVMSG and NOTICE", () => {
  it("delivers a message to yourself", async () => {
    const { a } = await pair();

    a.transport.input("PRIVMSG alice me");
    await settle();
    expect(a.transport.take()).toEqual([":alice!~alice@cloaked.test PRIVMSG alice me"]);
  });

  it("sends to the first four targets and refuses the rest with 407", async () => {
    const { a, b } = await pair();

    a.transport.input("PRIVMSG bob,#room,nobody,$*.com,bob2 :hi");
    await settle();
    expect(b.transport.take()).toEqual([":alice!~alice@cloaked.test PRIVMSG bob hi", ":alice!~alice@cloaked.test PRIVMSG #room hi"]);
    expect(a.transport.take()).toEqual([
      ":irc.test 401 alice nobody :No such nick/channel",
      ":irc.test 401 alice $*.com :No such nick/channel",
      ":irc.test 407 alice bob2 :Too many targets, only the first 4 were sent",
    ]);
  });

  it("refuses a message that would pass 512 bytes once relayed", async () => {
    const { a, b } = await pair();

    a.transport.input(`PRIVMSG #room :${"x".repeat(470)}`);
    await settle();
    expect(a.transport.take()).toEqual([":irc.test 417 alice :Line too long to be relayed without truncation"]);
    expect(b.transport.take()).toEqual([]);
  });

  it("refuses client tags over 4094 bytes with 417", async () => {
    const { a, b } = await pair();

    a.transport.input(`@+example=${"a".repeat(4096)} PRIVMSG #room :hi`);
    await settle();
    expect(a.transport.take()).toEqual([":irc.test 417 alice :Input line was too long"]);
    expect(b.transport.take()).toEqual([]);
  });
});

describe("TOPIC", () => {
  it("refuses to show the topic to a non-member with 442", async () => {
    const { network } = await pair();
    const c = network.connect();

    await register(c, "carol");
    c.transport.input("TOPIC #room", "TOPIC #nowhere");
    await settle();
    expect(c.transport.take()).toEqual([":irc.test 442 carol #room :You're not on that channel", ":irc.test 403 carol #nowhere :No such channel"]);
  });
});

describe("NAMES", () => {
  it("lists several channels and ends with one 366 for the list", async () => {
    const { a, b } = await pair();

    b.transport.input("JOIN #other");
    await settle();
    b.transport.take();
    a.transport.input("NAMES #room,#none,#other");
    await settle();
    expect(a.transport.take()).toEqual([
      ":irc.test 353 alice = #room :@alice bob",
      ":irc.test 353 alice = #other @bob",
      ":irc.test 366 alice #room,#none,#other :End of /NAMES list",
    ]);
  });
});

describe("Replica", () => {
  it("forgets the topic once the channel empties", () => {
    const user = { nick: "alice", user: "~a", host: "h", realname: "r", account: null };
    const replica = new Replica({ name: "#room", seq: 1, topic: { text: "old", by: "alice", at: 0 }, members: [{ sid: "s1", relay: "r1", user, modes: "o", joinedAt: 0 }] }, "r1");

    replica.apply({ seq: 2, event: { kind: "part", id: "p", at: 0, sid: "s1", from: user, channel: "#room", reason: null } });
    expect(replica.view().topic).toBeNull();
  });
});
