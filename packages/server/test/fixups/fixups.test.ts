import { describe, expect, it } from "vitest";

import { msgidOf, sha256 } from "../../src/session/output/msgid.ts";

import { register, settle, TestNetwork, type TestClient } from "../support/network.ts";

async function send(client: TestClient, ...lines: readonly string[]): Promise<string[]> {
  client.transport.input(...lines);
  await settle();

  return client.transport.take();
}

async function pair() {
  const network = new TestNetwork();
  const a = network.connect();
  const b = network.connect();

  await register(a, "alice");
  await register(b, "bob");

  return { network, a, b };
}

describe("user MODE reaches the network", () => {
  it("counts +i and drops -o in LUSERS", async () => {
    const { a, b } = await pair();

    await send(a, "MODE alice +i", "OPER operuser operpassword");
    await settle();
    a.transport.take();

    const before = await send(b, "LUSERS");

    expect(before[0]).toBe(":irc.test 251 bob :There are 1 users and 1 invisible on 1 servers");
    expect(before[1]).toBe(":irc.test 252 bob 1 :operator(s) online");

    await send(a, "MODE alice -io");

    const after = await send(b, "LUSERS");

    expect(after[0]).toBe(":irc.test 251 bob :There are 2 users and 0 invisible on 1 servers");
    expect(after[1]).toBe(":irc.test 252 bob 0 :operator(s) online");
  });
});

describe("004", () => {
  it("lists every user and channel mode the server knows", async () => {
    const client = new TestNetwork().connect();
    const lines = await send(client, "NICK alice", "USER alice 0 * :Alice A");

    expect(lines[3]).toBe(":irc.test 004 alice irc.test test-0 iow CIbeiklmnopstuv Ibeklov");
  });
});

describe("service nicks", () => {
  it("are erroneous for users, in any case", async () => {
    const { a } = await pair();

    expect(await send(a, "NICK NickServ", "NICK chanserv", "NICK HistServ_")).toEqual([
      ":irc.test 432 alice NickServ :Erroneous nickname",
      ":irc.test 432 alice chanserv :Erroneous nickname",
      ":alice!~alice@cloaked.test NICK HistServ_",
    ]);
  });
});

describe("+s and +p channels", () => {
  it("hide from non-members in LIST, NAMES and WHO, and show their NAMES symbol", async () => {
    const { a, b } = await pair();

    await send(a, "JOIN #sec", "JOIN #priv", "JOIN #open", "MODE #sec +s", "MODE #priv +p");

    expect(await send(a, "NAMES #sec,#priv")).toEqual([
      ":irc.test 353 alice @ #sec @alice",
      ":irc.test 353 alice * #priv @alice",
      ":irc.test 366 alice #sec,#priv :End of /NAMES list",
    ]);
    expect((await send(a, "LIST")).filter((line) => line.includes(" 322 "))).toHaveLength(3);
    expect(await send(b, "LIST")).toEqual([
      ":irc.test 321 bob Channel :Users  Name",
      ":irc.test 322 bob #open 1 :",
      ":irc.test 323 bob :End of /LIST",
    ]);
    expect(await send(b, "NAMES #sec,#priv", "WHO #sec")).toEqual([
      ":irc.test 366 bob #sec,#priv :End of /NAMES list",
      ":irc.test 315 bob #sec :End of WHO list",
    ]);
    expect((await send(b, "WHOIS alice")).filter((line) => line.includes(" 319 "))).toEqual([":irc.test 319 bob alice @#open"]);
    expect(await send(b, "JOIN #sec")).toContain(":irc.test 353 bob @ #sec :@alice bob");
  });
});

describe("msgid", () => {
  it("is SHA-256 underneath", () => {
    // Digests from Python's hashlib; 55 and 56 bytes straddle the one-block padding edge.
    const vectors: readonly (readonly [string, string])[] = [
      ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
      ["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
      ["quit:3f1c", "bc0b64eb7406a417a7dab2789466594d2a4d2ed932cfd3e4f935262479eac0bd"],
      ["x".repeat(55), "d5e285683cd4efc02d021a5c62014694958901005d6f71e89e0989fac77e4072"],
      ["x".repeat(56), "04c26261370ee7541549d16dee320c723e3fd14671e66a099afe0a377c16888e"],
      ["x".repeat(200), "aa20c23e3201834050679e1d88941b9a6fed0557c9a705cb2c315e2e63fd486d"],
    ];

    for (const [text, hex] of vectors) expect([...sha256(text)].map((byte) => byte.toString(16).padStart(2, "0")).join("")).toBe(hex);
  });

  it("never shows a session id, and is the same for one QUIT seen through two channels", async () => {
    const network = new TestNetwork();
    const a = network.connect();
    const b = network.connect();

    await register(a, "alice", ["message-tags"]);
    await register(b, "bob", ["message-tags"]);
    await send(a, "JOIN #one", "JOIN #two");
    await send(b, "JOIN #one", "JOIN #two", "NICK bobby");
    a.transport.take();
    await send(b, "QUIT :bye");

    const quits = a.transport.take();

    expect(quits).toEqual([`@msgid=${msgidOf(`quit:${b.sid}`)} :bobby!~bob@cloaked.test QUIT :Quit: bye`]);
    expect(quits.join("")).not.toContain(b.sid);
  });
});

describe("WHOIS 379", () => {
  it("shows user modes to the user itself only", async () => {
    const { a, b } = await pair();

    await send(a, "MODE alice +i");
    expect((await send(a, "WHOIS alice")).filter((line) => line.includes(" 379 "))).toEqual([":irc.test 379 alice alice :is using modes +i"]);
    expect((await send(b, "WHOIS alice")).filter((line) => line.includes(" 379 "))).toEqual([]);
  });
});
