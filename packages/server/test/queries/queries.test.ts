import { describe, expect, it } from "vitest";

import { register, settle, TestNetwork, type TestClient } from "../support/network.ts";

async function send(client: TestClient, ...lines: readonly string[]): Promise<string[]> {
  client.transport.input(...lines);
  await settle();

  return client.transport.take();
}

async function pair(capsA: readonly string[] = [], capsB: readonly string[] = []) {
  const network = new TestNetwork();
  const a = network.connect(true);
  const b = network.connect();

  await register(a, "alice", capsA);
  await register(b, "bob", capsB);

  return { network, a, b };
}

describe("AWAY", () => {
  it("acknowledges, answers PRIVMSG with 301 and shows in WHOIS and USERHOST", async () => {
    const { a, b } = await pair();

    expect(await send(a, "AWAY :lunch")).toEqual([":irc.test 306 alice :You have been marked as being away"]);
    expect(await send(b, "PRIVMSG alice :hi")).toEqual([":irc.test 301 bob alice lunch"]);
    expect(await send(b, "NOTICE alice :hi")).toEqual([]);
    expect(await send(b, "USERHOST alice nobody")).toEqual([":irc.test 302 bob alice=-~alice@cloaked.test"]);
    expect((await send(b, "WHOIS alice")).filter((line) => line.includes(" 301 "))).toEqual([":irc.test 301 bob alice lunch"]);
    a.transport.take();

    expect(await send(a, "AWAY :")).toEqual([":irc.test 305 alice :You are no longer marked as being away"]);
    expect(await send(b, "PRIVMSG alice :back?")).toEqual([]);
    expect(await send(b, "USERHOST alice")).toEqual([":irc.test 302 bob alice=+~alice@cloaked.test"]);
  });

  it("notifies away-notify members, not the user itself, and on join", async () => {
    const { a, b } = await pair(["away-notify"]);

    await send(a, "JOIN #room");
    await send(b, "JOIN #room");
    a.transport.take();

    expect(await send(b, "AWAY :brb")).toEqual([":irc.test 306 bob :You have been marked as being away"]);
    expect(a.transport.take()).toEqual([":bob!~bob@cloaked.test AWAY brb"]);

    await send(b, "PART #room");
    a.transport.take();
    await send(b, "JOIN #room");
    expect(a.transport.take()).toEqual([":bob!~bob@cloaked.test JOIN #room", ":bob!~bob@cloaked.test AWAY brb"]);

    await send(b, "AWAY");
    expect(a.transport.take()).toEqual([":bob!~bob@cloaked.test AWAY"]);
  });
});

describe("WHO", () => {
  it("lists channel members with H/G and prefixes", async () => {
    const { a, b } = await pair();

    await send(a, "JOIN #room");
    await send(b, "JOIN #room", "AWAY :gone");

    expect(await send(b, "WHO #ROOM")).toEqual([
      ":irc.test 352 bob #room ~alice cloaked.test irc.test alice H@ :0 alice real",
      ":irc.test 352 bob #room ~bob cloaked.test irc.test bob G :0 bob real",
      ":irc.test 315 bob #ROOM :End of WHO list",
    ]);
  });

  it("matches nicks and masks across the network", async () => {
    const { b } = await pair();

    expect(await send(b, "WHO Alice")).toEqual([":irc.test 352 bob * ~alice cloaked.test irc.test alice H :0 alice real", ":irc.test 315 bob Alice :End of WHO list"]);
    expect(await send(b, "WHO ali*")).toEqual([":irc.test 352 bob * ~alice cloaked.test irc.test alice H :0 alice real", ":irc.test 315 bob ali* :End of WHO list"]);
    expect(await send(b, "WHO *")).toHaveLength(3);
    expect(await send(b, "WHO nobody")).toEqual([":irc.test 315 bob nobody :End of WHO list"]);
  });

  it("answers WHOX with the asked fields in canonical order and the token", async () => {
    const { b } = await pair();

    expect(await send(b, "WHO alice %nt,42")).toEqual([":irc.test 354 bob 42 alice", ":irc.test 315 bob alice :End of WHO list"]);
    expect((await send(b, "WHO alice %tcuihsnfdlaor,1"))[0]).toBe(
      ":irc.test 354 bob 1 * ~alice 255.255.255.255 cloaked.test irc.test alice H 0 0 0 n/a :alice real",
    );
  });
});

describe("WHOIS and WHOWAS", () => {
  it("shows user, channels with prefixes, server, idle and end", async () => {
    const { a, b } = await pair();

    await send(a, "JOIN #one", "JOIN #two");

    const lines = await send(b, "WHOIS alice");

    expect(lines.map((line) => line.split(" ")[1])).toEqual(["311", "319", "312", "671", "317", "318"]);
    expect(lines[1]).toBe(":irc.test 319 bob alice :@#one @#two");
    expect(lines[4]).toMatch(/^:irc\.test 317 bob alice \d+ 1 :seconds idle, signon time$/);
  });

  it("remembers released nicks newest first and honours the count", async () => {
    const network = new TestNetwork();
    const a = network.connect();

    await register(a, "alice");
    await send(a, "NICK alicia", "NICK alice2");

    expect(await send(a, "WHOWAS alice")).toEqual([
      ":irc.test 314 alice2 alice ~alice cloaked.test * :alice real",
      expect.stringMatching(/^:irc\.test 312 alice2 alice irc\.test :/),
      ":irc.test 369 alice2 alice :End of WHOWAS",
    ]);
    expect(await send(a, "WHOWAS nobody")).toEqual([":irc.test 406 alice2 nobody :There was no such nickname", ":irc.test 369 alice2 nobody :End of WHOWAS"]);
  });
});

describe("server queries", () => {
  it("answers ISON, TIME, LINKS and HELP", async () => {
    const { b } = await pair();

    expect(await send(b, "ISON :ALICE nobody bob")).toEqual([":irc.test 303 bob :alice bob"]);
    expect(await send(b, "TIME")).toEqual([expect.stringMatching(/^:irc\.test 391 bob irc\.test :/)]);
    expect(await send(b, "LINKS")).toEqual([":irc.test 365 bob * :End of /LINKS list"]);
    expect((await send(b, "INFO *.test")).at(-1)).toBe(":irc.test 374 bob :End of INFO list");
    expect((await send(b, "INFO alice")).at(-1)).toBe(":irc.test 374 bob :End of INFO list");
    expect(await send(b, "INFO elsewhere.example")).toEqual([":irc.test 402 bob elsewhere.example :No such server"]);
    expect(await send(b, "HELP privmsg")).toEqual([
      ":irc.test 704 bob PRIVMSG :** Help for PRIVMSG **",
      ":irc.test 705 bob PRIVMSG :See https://modern.ircdocs.horse/#privmsg-message",
      ":irc.test 706 bob PRIVMSG :End of /HELP",
    ]);
    expect(await send(b, "HELP nope")).toEqual([":irc.test 524 bob NOPE :No help available on this topic"]);
  });

  it("counts registered users in LUSERS", async () => {
    const { b } = await pair();
    const lines = await send(b, "LUSERS");

    expect(lines[0]).toBe(":irc.test 251 bob :There are 2 users and 0 invisible on 1 servers");
    expect(lines.at(-1)).toBe(":irc.test 266 bob 2 2 :Current global users 2, max 2");
  });
});
