import { describe, expect, it } from "vitest";

import { capNotify } from "../../src/session/registration/caps.ts";
import { msgidOf } from "../../src/session/output/msgid.ts";
import { register, settle, TestNetwork, type TestClient } from "../support/network.ts";

// Batch ids are random; name them by order of appearance.
function lines(client: TestClient): string[] {
  const ids = new Map<string, string>();

  return client.transport.take().map((line) =>
    line.replace(/(?<=batch=|BATCH [+-])[A-Za-z0-9-]+/g, (id) => {
      if (!ids.has(id)) ids.set(id, `b${ids.size + 1}`);

      return ids.get(id) ?? id;
    }),
  );
}

async function client(network: TestNetwork, nick: string, caps: readonly string[] = []): Promise<TestClient> {
  const connected = network.connect();

  await register(connected, nick, caps);

  return connected;
}

async function say(target: TestClient, ...input: string[]): Promise<void> {
  target.transport.input(...input);
  await settle();
}

describe("labeled-response", () => {
  const caps = ["batch", "labeled-response", "echo-message", "message-tags"];

  it("ACKs a silent command, labels a single reply and batches several", async () => {
    const network = new TestNetwork();
    const a = await client(network, "alice", caps);

    await say(a, "@label=1 PONG x", "@label=2 PING tok", "@label=3 NONEXISTENT_COMMAND", "@label=4 JOIN #room");
    expect(lines(a)).toEqual([
      "@label=1 :irc.test ACK",
      "@label=2 :irc.test PONG irc.test tok",
      "@label=3 :irc.test 421 alice NONEXISTENT_COMMAND :Unknown command",
      "@label=4 :irc.test BATCH +b1 labeled-response",
      `@msgid=${msgidOf("event2")};batch=b1 :alice!~alice@cloaked.test JOIN #room`,
      "@batch=b1 :irc.test 353 alice = #room @alice",
      "@batch=b1 :irc.test 366 alice #room :End of /NAMES list",
      ":irc.test BATCH -b1",
    ]);
  });

  it("labels only the echo of a self-DM, and nothing the recipients get", async () => {
    const network = new TestNetwork();
    const a = await client(network, "alice", caps);
    const b = await client(network, "bob");

    await say(a, "@label=x;+draft/react=y PRIVMSG alice,bob :hi");

    const out = lines(a);

    // The copy alice receives as recipient goes out at once; the echoes wait for the batch.
    expect(out[1]).toBe("@label=x :irc.test BATCH +b1 labeled-response");
    expect(out.filter((line) => line.includes("PRIVMSG alice hi"))).toHaveLength(2);
    expect(out.filter((line) => line.includes("label=x"))).toHaveLength(1);
    expect(lines(b)).toEqual([":alice!~alice@cloaked.test PRIVMSG bob hi"]);
  });
});

describe("TAGMSG", () => {
  it("reaches message-tags members with client tags only, and echoes with echo-message", async () => {
    const network = new TestNetwork();
    const a = await client(network, "alice", ["message-tags", "echo-message"]);
    const b = await client(network, "bob", ["message-tags"]);
    const c = await client(network, "carol", ["server-time"]);

    for (const member of [a, b, c]) await say(member, "JOIN #room");

    for (const member of [a, b, c]) member.transport.take();

    await say(a, "@+typing=active;secret=x TAGMSG #room");

    const [echo] = lines(a);

    expect(echo).toMatch(/^@\+typing=active;msgid=\S+ :alice!~alice@cloaked.test TAGMSG #room$/);
    expect(lines(b)).toEqual([echo]);
    expect(lines(c)).toEqual([]);
  });
});

describe("SETNAME", () => {
  it("tells setname members once and updates WHOIS", async () => {
    const network = new TestNetwork();
    const a = await client(network, "alice", ["setname"]);
    const b = await client(network, "bob", ["setname"]);
    const c = await client(network, "carol");

    for (const member of [a, b, c]) await say(member, "JOIN #one", "JOIN #two");

    for (const member of [a, b, c]) member.transport.take();

    await say(a, "SETNAME :Alice Again");
    expect(lines(a)).toEqual([":alice!~alice@cloaked.test SETNAME :Alice Again"]);
    expect(lines(b)).toEqual([":alice!~alice@cloaked.test SETNAME :Alice Again"]);
    expect(lines(c)).toEqual([]);

    await say(c, "WHOIS alice");
    expect(lines(c)[0]).toBe(":irc.test 311 carol alice ~alice cloaked.test * :Alice Again");
  });
});

describe("MONITOR", () => {
  it("reports status, then nicks coming online, changing and going", async () => {
    const network = new TestNetwork();
    const a = await client(network, "alice");
    const b = await client(network, "bob");

    await say(a, "MONITOR + bob,carol,bad!nick");
    expect(lines(a)).toEqual([
      ":irc.test 432 alice bad!nick :Erroneous nickname",
      ":irc.test 730 alice bob",
      ":irc.test 731 alice carol",
    ]);

    const c = await client(network, "carol");

    expect(lines(a)).toEqual([":irc.test 730 alice carol"]);

    await say(c, "NICK Carol");
    expect(lines(a)).toEqual([]);

    await say(c, "NICK dave");
    expect(lines(a)).toEqual([":irc.test 731 alice Carol"]);

    await say(b, "QUIT");
    expect(lines(a)).toEqual([":irc.test 731 alice bob"]);

    await say(a, "MONITOR - carol", "MONITOR L", "MONITOR S", "MONITOR C", "MONITOR L");
    expect(lines(a)).toEqual([
      ":irc.test 732 alice bob",
      ":irc.test 733 alice :End of MONITOR list",
      ":irc.test 731 alice bob",
      ":irc.test 733 alice :End of MONITOR list",
    ]);

    await say(c, "NICK carol");
    expect(lines(a)).toEqual([]);
  });
});

describe("CAP", () => {
  it("shows values only to 302 clients", async () => {
    const network = new TestNetwork();
    const old = network.connect();
    const modern = network.connect();

    await say(old, "CAP LS");
    await say(modern, "CAP LS 302");
    expect(lines(old)[0]).toContain(" sasl ");
    expect(lines(modern)[0]).toContain(" sasl=PLAIN ");
  });

  it("announces caps coming and going to cap-notify clients, and DEL disables them", async () => {
    const network = new TestNetwork();
    const a = await client(network, "alice", ["sasl", "server-time"]);
    const b = await client(network, "bob");

    capNotify(a.session, "DEL", ["sasl"]);
    capNotify(b.session, "NEW", ["sasl"]);
    expect(lines(a)).toEqual([":irc.test CAP alice DEL sasl"]);
    expect([...a.session.state.caps]).toEqual(["cap-notify", "server-time"]);
    expect(lines(b)).toEqual([]);
  });
});

describe("draft/no-implicit-names", () => {
  it("skips NAMES after JOIN but still answers NAMES", async () => {
    const network = new TestNetwork();
    const a = await client(network, "alice", ["draft/no-implicit-names"]);

    await say(a, "JOIN #room", "NAMES #room");
    expect(lines(a)).toEqual([
      ":alice!~alice@cloaked.test JOIN #room",
      ":irc.test 353 alice = #room @alice",
      ":irc.test 366 alice #room :End of /NAMES list",
    ]);
  });
});
