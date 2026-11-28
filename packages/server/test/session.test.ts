import { describe, expect, it } from "vitest";

import { register, settle, TestNetwork } from "./support/network.ts";

describe("registration", () => {
  it("sends the welcome burst in order once NICK and USER are in", async () => {
    const client = new TestNetwork().connect();

    client.transport.input("NICK alice", "USER alice 0 * :Alice A");
    await settle();

    const lines = client.transport.take();

    expect(lines.map((line) => line.split(" ")[1])).toEqual(["001", "002", "003", "004", "005", "005", "251", "252", "253", "254", "255", "265", "266", "375", "372", "372", "376"]);
    expect(lines[0]).toBe(":irc.test 001 alice :Welcome to the testnet IRC Network alice!~alice@cloaked.test");
  });

  it("holds registration through CAP negotiation until CAP END", async () => {
    const client = new TestNetwork().connect();

    client.transport.input("CAP LS 302", "NICK bob", "USER bob 0 * :Bob");
    await settle();
    expect(client.transport.take()).toEqual([
      ":irc.test CAP * LS :account-notify account-tag away-notify batch cap-notify draft/account-registration=before-connect,min-password-length=8,max-password-length=300 draft/chathistory draft/no-implicit-names echo-message extended-join invite-notify labeled-response message-tags multi-prefix sasl=PLAIN server-time setname userhost-in-names",
    ]);

    client.transport.input("CAP REQ :server-time bogus", "CAP REQ :server-time multi-prefix", "CAP LIST", "CAP END");
    await settle();

    const lines = client.transport.take();

    expect(lines.slice(0, 3)).toEqual([
      ":irc.test CAP * NAK :server-time bogus",
      ":irc.test CAP * ACK :server-time multi-prefix",
      ":irc.test CAP * LIST :cap-notify server-time multi-prefix",
    ]);
    expect(lines[3]).toMatch(/ 001 bob /);
  });

  it("rejects bad and taken nicks", async () => {
    const network = new TestNetwork();
    const first = network.connect();

    await register(first, "carol");

    const second = network.connect();

    second.transport.input("NICK", "NICK bad!nick", "NICK Carol");
    // A taken nick is retried once after 500 ms before 433.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(second.transport.take()).toEqual([
      ":irc.test 431 * :No nickname given",
      ":irc.test 432 * bad!nick :Erroneous nickname",
      ":irc.test 433 * Carol :Nickname is already in use",
    ]);
  });

  it("answers PING before registration and refuses other commands", async () => {
    const client = new TestNetwork().connect();

    client.transport.input("PING :token", "JOIN #x", "FOO");
    await settle();
    expect(client.transport.take()).toEqual([
      ":irc.test PONG irc.test token",
      ":irc.test 451 * :You have not registered",
      ":irc.test 451 * :You have not registered",
    ]);
  });

  it("echoes QUIT, then closes with ERROR", async () => {
    const client = new TestNetwork().connect();

    await register(client, "dave");
    client.transport.input("QUIT :gone");
    await client.done;
    expect(client.transport.take()).toEqual([":dave!~dave@cloaked.test QUIT :Quit: gone", "ERROR :Closing Link: cloaked.test (Quit: gone)"]);
    expect(client.transport.closeReason).toBe("Quit: gone");
  });

  it("replies 417 to an over-long line and 421 to an unknown command", async () => {
    const client = new TestNetwork().connect();

    await register(client, "erin");
    client.transport.input(`PRIVMSG erin :${"x".repeat(600)}`, "FROB");
    await settle();
    expect(client.transport.take()).toEqual([":irc.test 417 erin :Input line was too long", ":irc.test 421 erin FROB :Unknown command"]);
  });
});
