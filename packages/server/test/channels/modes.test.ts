import { describe, expect, it } from "vitest";

import { register, settle, TestNetwork, type TestClient } from "../support/network.ts";

const ALICE = ":alice!~alice@cloaked.test";

// Registers each nick and joins #room; returns a lookup by nick.
async function room(...nicks: readonly string[]): Promise<(nick: string) => TestClient> {
  const network = new TestNetwork();
  const clients = new Map<string, TestClient>();

  for (const nick of nicks) {
    const client = network.connect();

    await register(client, nick, nick === "alice" ? ["multi-prefix"] : []);
    client.transport.input("JOIN #room");
    await settle();
    clients.set(nick, client);
  }

  for (const client of clients.values()) client.transport.take();

  return (nick) => {
    const client = clients.get(nick);

    if (client === undefined) throw new Error(`no client ${nick}`);

    return client;
  };
}

async function lines(client: TestClient, ...input: readonly string[]): Promise<readonly string[]> {
  client.transport.input(...input);
  await settle();

  return client.transport.take();
}

describe("channel MODE", () => {
  it("answers 324 and 329, sets and clears flags in one MODE line, and refuses non-ops", async () => {
    const who = await room("alice", "bob");
    const a = who("alice");
    const b = who("bob");

    expect(await lines(a, "MODE #room")).toEqual([":irc.test 324 alice #room +nt", expect.stringMatching(/^:irc\.test 329 alice #room \d+$/)]);
    expect(await lines(a, "MODE #room +iz-t")).toEqual([":irc.test 472 alice z :is unknown mode char to me", `${ALICE} MODE #room +i-t`]);
    expect(b.transport.take()).toEqual([`${ALICE} MODE #room +i-t`]);
    expect(await lines(b, "MODE #room +m", "MODE #room +b")).toEqual([
      ":irc.test 482 bob #room :You're not channel operator",
      ":irc.test 368 bob #room :End of channel ban list",
    ]);
    expect(await lines(a, "MODE #room +n")).toEqual([":irc.test 324 alice #room +in", expect.stringMatching(/ 329 alice #room \d+$/)]);
  });

  it("grants prefixes that NAMES shows, with 441 for strangers and 401 for unknown nicks", async () => {
    const who = await room("alice", "bob", "carol");
    const a = who("alice");
    const b = who("bob");

    expect(await lines(a, "MODE #room +ov bob alice", "NAMES #room")).toEqual([
      `${ALICE} MODE #room +ov bob alice`,
      ":irc.test 353 alice = #room :@+alice @bob carol",
      ":irc.test 366 alice #room :End of /NAMES list",
    ]);
    expect(b.transport.take()).toEqual([`${ALICE} MODE #room +ov bob alice`]);
    expect(await lines(b, "MODE #room -o alice", "MODE #room +o nobody")).toEqual([
      ":bob!~bob@cloaked.test MODE #room -o alice",
      ":irc.test 401 bob nobody :No such nick/channel",
    ]);
  });

  it("validates keys and limits with 696 and enforces them on JOIN", async () => {
    const network = new TestNetwork();
    const [a, b] = [network.connect(), network.connect()];

    await register(a, "alice");
    await register(b, "bob");
    await lines(a, "JOIN #room");
    expect(await lines(a, "MODE #room +k :has space", "MODE #room +l :-1", "MODE #room +kl beer 1")).toEqual([
      ":irc.test 696 alice #room k * :Invalid key",
      ":irc.test 696 alice #room l -1 :Invalid limit",
      `${ALICE} MODE #room +kl beer 1`,
    ]);
    expect(await lines(b, "JOIN #room beer")).toEqual([":irc.test 471 bob #room :Cannot join channel (+l)"]);
    await lines(a, "MODE #room -l");
    expect(await lines(b, "JOIN #room wine")).toEqual([":irc.test 475 bob #room :Cannot join channel (+k)"]);
    expect((await lines(b, "JOIN #room beer"))[0]).toBe(":bob!~bob@cloaked.test JOIN #room");
  });

  it("keeps ban lists with masks, exceptions and case-insensitive removal", async () => {
    const network = new TestNetwork();
    const [a, b] = [network.connect(), network.connect()];

    await register(a, "alice");
    await register(b, "bob");
    await lines(a, "JOIN #room");
    expect(await lines(a, "MODE #room +b BOB", "MODE #room +b")).toEqual([
      `${ALICE} MODE #room +b BOB!*@*`,
      expect.stringMatching(/^:irc\.test 367 alice #room BOB!\*@\* alice!~alice@cloaked\.test \d+$/),
      ":irc.test 368 alice #room :End of channel ban list",
    ]);
    expect(await lines(b, "JOIN #room")).toEqual([":irc.test 474 bob #room :Cannot join channel (+b)"]);
    await lines(a, "MODE #room +e *!~bob@*");
    expect((await lines(b, "JOIN #room"))[0]).toBe(":bob!~bob@cloaked.test JOIN #room");
    expect(await lines(b, "PRIVMSG #room :hi")).toEqual([]);
    expect(await lines(a, "MODE #room -b bob!*@*")).toEqual([
      ":bob!~bob@cloaked.test JOIN #room",
      ":bob!~bob@cloaked.test PRIVMSG #room hi",
      `${ALICE} MODE #room -b BOB!*@*`,
    ]);
  });
});

describe("INVITE and KICK", () => {
  it("invites past +i once, lists pending invites and refuses 443, 442 and non-ops", async () => {
    const network = new TestNetwork();
    const [a, b, c] = [network.connect(), network.connect(), network.connect()];

    await register(a, "alice");
    await register(b, "bob");
    await register(c, "carol");
    await lines(a, "JOIN #room", "MODE #room +i");
    expect(await lines(b, "JOIN #room", "INVITE carol #room")).toEqual([
      ":irc.test 473 bob #room :Cannot join channel (+i)",
      ":irc.test 442 bob #room :You're not on that channel",
    ]);
    expect(await lines(a, "INVITE nobody #room", "INVITE Bob #room")).toEqual([
      ":irc.test 401 alice nobody :No such nick/channel",
      ":irc.test 341 alice bob #room",
    ]);
    expect(await lines(b, "INVITE")).toEqual([`${ALICE} INVITE bob #room`, ":irc.test 336 bob #room", ":irc.test 337 bob :End of /INVITE list"]);
    expect((await lines(b, "JOIN #room", "INVITE"))[0]).toBe(":bob!~bob@cloaked.test JOIN #room");
    expect(await lines(b, "INVITE alice #room", "PART #room", "JOIN #room")).toEqual([
      ":irc.test 482 bob #room :You're not channel operator",
      ":bob!~bob@cloaked.test PART #room",
      ":irc.test 473 bob #room :Cannot join channel (+i)",
    ]);
    a.transport.take();
    expect(await lines(a, "INVITE alice #room")).toEqual([":irc.test 443 alice alice #room :is already on channel"]);
  });

  it("kicks several nicks with the kicker's nick as the default reason", async () => {
    const who = await room("alice", "bob", "carol");
    const a = who("alice");
    const b = who("bob");
    const c = who("carol");

    expect(await lines(b, "KICK #room alice")).toEqual([":irc.test 482 bob #room :You're not channel operator"]);
    expect(await lines(a, "KICK #room bob,nobody,carol")).toEqual([
      `${ALICE} KICK #room bob alice`,
      ":irc.test 441 alice nobody #room :They aren't on that channel",
      `${ALICE} KICK #room carol alice`,
    ]);
    expect(c.transport.take()).toEqual([`${ALICE} KICK #room bob alice`, `${ALICE} KICK #room carol alice`]);
    expect(await lines(b, "PRIVMSG #room :back?", "KICK #nowhere alice")).toEqual([
      `${ALICE} KICK #room bob alice`,
      ":irc.test 404 bob #room :Cannot send to channel",
      ":irc.test 403 bob #nowhere :No such channel",
    ]);
  });
});

describe("message enforcement", () => {
  it("sends STATUSMSG to ops only and enforces +m and +C", async () => {
    const who = await room("alice", "bob", "carol");
    const a = who("alice");
    const b = who("bob");
    const c = who("carol");

    await lines(a, "MODE #room +o bob");
    c.transport.take();
    expect(await lines(c, "PRIVMSG @#room :ops only")).toEqual([]);
    expect(a.transport.take()).toEqual([":carol!~carol@cloaked.test PRIVMSG @#room :ops only"]);
    expect(b.transport.take()).toEqual([`${ALICE} MODE #room +o bob`, ":carol!~carol@cloaked.test PRIVMSG @#room :ops only"]);
    await lines(a, "MODE #room +mC", "MODE #room +v carol");
    c.transport.take();
    expect(await lines(c, "PRIVMSG #room :\x01ACTION waves\x01", "PRIVMSG #room :\x01VERSION\x01")).toEqual([
      ":irc.test 404 carol #room :Cannot send to channel",
    ]);
    await lines(a, "MODE #room -v carol");
    c.transport.take();
    expect(await lines(c, "PRIVMSG #room :hi")).toEqual([":irc.test 404 carol #room :Cannot send to channel"]);
  });
});

describe("user MODE", () => {
  it("shows and sets our own modes and refuses others'", async () => {
    const who = await room("alice", "bob");
    const a = who("alice");

    expect(await lines(a, "MODE alice", "MODE alice +iwo-z", "MODE alice", "MODE bob", "MODE nobody")).toEqual([
      ":irc.test 221 alice +",
      ":irc.test 501 alice :Unknown MODE flag",
      `${ALICE} MODE alice +iw`,
      ":irc.test 221 alice +iw",
      ":irc.test 502 alice :Can't change mode for other users",
      ":irc.test 401 alice nobody :No such nick/channel",
    ]);
  });
});
