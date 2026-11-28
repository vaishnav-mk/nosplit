import { describe, expect, it } from "vitest";

import { register, settle, TestNetwork, type TestClient } from "./support/network.ts";


// PBKDF2 runs on the thread pool, so wait for a line rather than a fixed number of turns.
async function until(client: TestClient, pattern: RegExp): Promise<string[]> {
  const lines: string[] = [];

  for (let round = 0; round < 200 && !lines.some((line) => pattern.test(line)); round += 1) {
    await settle();
    lines.push(...client.transport.take());
  }

  return lines;
}

async function registered(network: TestNetwork, nick: string, caps: readonly string[] = []): Promise<TestClient> {
  const client = network.connect();

  await register(client, nick, caps);

  return client;
}

describe("account registration and SASL", () => {
  it("registers before connecting, then logs in with SASL PLAIN", async () => {
    const network = new TestNetwork();
    const first = network.connect();

    first.transport.input("CAP LS 302", "CAP REQ :draft/account-registration", "NICK jilles", "REGISTER * * sesame12");

    const lines = await until(first, / 900 /);

    expect(lines).toContain(":irc.test REGISTER SUCCESS jilles :Account created");
    expect(lines).toContain(":irc.test 900 * *!*@cloaked.test jilles :You are now logged in as jilles");
    first.transport.input("QUIT");
    await first.done;

    const second = network.connect();

    second.transport.input("CAP LS 302", "CAP REQ :sasl", "AUTHENTICATE PLAIN");
    await settle();
    expect(second.transport.take().at(-1)).toBe(":irc.test AUTHENTICATE +");
    second.transport.input(`AUTHENTICATE ${btoa("\0JILLES\0wrongpass")}`);
    expect((await until(second, / 904 /)).at(-1)).toBe(":irc.test 904 * :SASL authentication failed");
    second.transport.input("AUTHENTICATE PLAIN", `AUTHENTICATE ${btoa("\0JILLES\0sesame12")}`);
    expect((await until(second, / 903 /)).slice(-2)).toEqual([
      ":irc.test 900 * *!*@cloaked.test jilles :You are now logged in as jilles",
      ":irc.test 903 * :SASL authentication successful",
    ]);
    second.transport.input("NICK jilles", "USER j 0 * :J", "CAP END");
    await settle();
    expect(second.session.state.user?.account).toBe("jilles");
  });

  it("refuses a second account for a nick and names that aren't the nick", async () => {
    const network = new TestNetwork();
    const a = await registered(network, "alice", ["draft/account-registration"]);

    a.transport.input("REGISTER bob * sesame12", "REGISTER * * short");
    expect(await until(a, /WEAK_PASSWORD/)).toEqual([
      ":irc.test FAIL REGISTER ACCOUNT_NAME_MUST_BE_NICK bob :Your account name must be your nickname",
      ":irc.test FAIL REGISTER WEAK_PASSWORD alice :Passwords must be at least 8 bytes",
    ]);
    a.transport.input("REGISTER alice * sesame12");
    await until(a, / 900 /);
    a.transport.input("REGISTER alice * sesame12", "VERIFY alice 1234");
    expect(await until(a, /VERIFY/)).toEqual([
      ":irc.test FAIL REGISTER ALREADY_AUTHENTICATED alice :You are already logged in",
      ":irc.test FAIL VERIFY ALREADY_AUTHENTICATED alice :You are already logged in",
    ]);
  });

  it("tells channel members with account-notify, and carries the account on later joins", async () => {
    const network = new TestNetwork();
    const watcher = await registered(network, "watcher", ["account-notify", "extended-join"]);
    const alice = await registered(network, "alice");

    watcher.transport.input("JOIN #room");
    alice.transport.input("JOIN #room");
    await settle();
    watcher.transport.take();
    alice.transport.take();
    alice.transport.input("PRIVMSG NickServ :REGISTER sesame12");
    expect(await until(alice, / 900 /)).toEqual([
      ":NickServ!NickServ@irc.test NOTICE alice :Account alice registered.",
      ":irc.test 900 alice alice!~alice@cloaked.test alice :You are now logged in as alice",
    ]);
    await settle();
    expect(watcher.transport.take()).toEqual([":alice!~alice@cloaked.test ACCOUNT alice"]);
    alice.transport.input("PART #room", "JOIN #room");
    await settle();
    expect(watcher.transport.take().at(-1)).toBe(":alice!~alice@cloaked.test JOIN #room alice :alice real");
  });

  it("identifies through NickServ with an account name", async () => {
    const network = new TestNetwork();
    const owner = await registered(network, "owner");

    owner.transport.input("NS REGISTER sesame12");
    await until(owner, /registered/);

    const other = await registered(network, "other");

    other.transport.input("NICKSERV IDENTIFY owner nope", "NICKSERV IDENTIFY owner sesame12");
    expect(await until(other, /identified/)).toEqual([
      ":NickServ!NickServ@irc.test NOTICE other :Invalid account name or password.",
      ":irc.test 900 other other!~other@cloaked.test owner :You are now logged in as owner",
      ":NickServ!NickServ@irc.test NOTICE other :You are now identified as owner.",
    ]);
  });
});

describe("operators", () => {
  it("answers OPER with 381 and +o, or 464 whatever was wrong", async () => {
    const network = new TestNetwork();
    const baz = await registered(network, "baz");

    baz.transport.input("OPER operuser wrong", "OPER nobody operpassword", "OPER operuser operpassword");
    expect(await until(baz, /MODE/)).toEqual([
      ":irc.test 464 baz :Password incorrect",
      ":irc.test 464 baz :Password incorrect",
      ":irc.test 381 baz :You are now an IRC operator",
      ":irc.test MODE baz +o",
    ]);
  });

  it("lets only operators KILL, and the victim quits", async () => {
    const network = new TestNetwork();
    const op = await registered(network, "ircop");
    const alice = await registered(network, "alice");

    alice.transport.input("KILL ircop :no");
    await settle();
    expect(alice.transport.take()).toEqual([":irc.test 481 alice :Permission Denied- You're not an IRC operator"]);
    op.transport.input("OPER operuser operpassword");
    await until(op, /MODE/);
    op.transport.input("KILL alice :bye now", "KILL nobody :x");
    await alice.done;
    expect(alice.transport.take()).toEqual([
      ":ircop!~ircop@cloaked.test KILL alice :bye now",
      ":alice!~alice@cloaked.test QUIT :Killed (ircop (bye now))",
      "ERROR :Closing Link: cloaked.test (Killed (ircop (bye now)))",
    ]);
    await settle();
    expect(op.transport.take()).toEqual([":irc.test 401 ircop nobody :No such nick/channel"]);
  });

  it("sends WALLOPS from operators to +w users only", async () => {
    const network = new TestNetwork();
    const op = await registered(network, "nick1");
    const deaf = await registered(network, "nick2");
    const listener = await registered(network, "nick3");

    listener.session.state.modes = "w";
    op.transport.input("WALLOPS :early");
    await settle();
    expect(op.transport.take()).toEqual([":irc.test 481 nick1 :Permission Denied- You're not an IRC operator"]);
    op.transport.input("OPER operuser operpassword");
    await until(op, /MODE/);
    op.transport.input("WALLOPS :hi everyone");
    await settle();
    expect(listener.transport.take()).toEqual([":nick1!~nick1@cloaked.test WALLOPS :hi everyone"]);
    expect(deaf.transport.take()).toEqual([]);
    expect(op.transport.take()).toEqual([]);
  });
});
