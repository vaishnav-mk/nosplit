import { describe, expect, it } from "vitest";

import { Replica } from "../../src/objects/relay/channels/replica.ts";
import { Latest } from "../../src/shared/net/latest.ts";
import type { JoinEvent, User } from "../../src/wire/events.ts";
import { register, settle, TestNetwork, type TestClient } from "../support/network.ts";

async function names(client: TestClient): Promise<string[]> {
  client.transport.input("NAMES #aud");
  await settle();

  return client.transport
    .take()
    .filter((line) => line.includes(" 353 "))
    .flatMap((line) => line.slice(line.indexOf("#aud ") + 5).replace(/^:/, "").split(" "));
}

describe("auditorium (+u), as Ergo and irctest chmodes/auditorium.py", () => {
  it("shows unprivileged presence only to privileged members, and lists only privileged members to the rest", async () => {
    const network = new TestNetwork();
    const [bar, g1, g2, g3] = [network.connect(), network.connect(), network.connect(), network.connect()];

    await register(bar, "bar");
    bar.transport.input("JOIN #aud", "MODE #aud +u");
    await settle();
    expect(bar.transport.take().at(-1)).toBe(":bar!~bar@cloaked.test MODE #aud +u");

    for (const [client, nick] of [[g1, "guest1"], [g2, "guest2"], [g3, "guest3"]] as const) {
      await register(client, nick);
      client.transport.input("JOIN #aud");
      await settle();
      expect(client.transport.take()).toEqual([`:${nick}!~${nick}@cloaked.test JOIN #aud`, `:irc.test 353 ${nick} = #aud @bar`, `:irc.test 366 ${nick} #aud :End of /NAMES list`]);
    }

    expect(bar.transport.take().filter((line) => line.includes(" JOIN "))).toHaveLength(3);
    expect(g1.transport.take()).toEqual([]);

    g1.transport.input("PRIVMSG #aud :hi you");
    await settle();
    expect(bar.transport.take()).toEqual([":guest1!~guest1@cloaked.test PRIVMSG #aud :hi you"]);
    expect(g2.transport.take()).toEqual([":guest1!~guest1@cloaked.test PRIVMSG #aud :hi you"]);

    expect(await names(bar)).toEqual(["@bar", "guest1", "guest2", "guest3"]);
    expect(await names(g2)).toEqual(["@bar"]);

    bar.transport.input("MODE #aud +v guest1");
    await settle();
    [bar, g1, g2, g3].forEach((client) => client.transport.take());
    expect(await names(g2)).toEqual(["@bar", "+guest1"]);

    g1.transport.input("PART #aud");
    await settle();
    expect(g2.transport.take()).toEqual([":guest1!~guest1@cloaked.test PART #aud"]);
    expect(bar.transport.take()).toEqual([":guest1!~guest1@cloaked.test PART #aud"]);
    g1.transport.input("JOIN #aud");
    await settle();
    g1.transport.take();
    bar.transport.take();

    g2.transport.input("PART #aud");
    g3.transport.input("QUIT");
    await settle();
    expect(bar.transport.take()).toEqual([":guest2!~guest2@cloaked.test PART #aud", ":guest3!~guest3@cloaked.test QUIT Quit"]);
    expect(g1.transport.take()).toEqual([]);
  });

  it("skips the member list in a join reply for draft/no-implicit-names", () => {
    const user: User = { nick: "a", user: "a", host: "h", realname: "a", account: null };
    const replica = new Replica({ name: "#big", seq: 0, topic: null, members: [] }, "relay:x:0");
    const join: JoinEvent = { kind: "join", id: "j", at: 0, sid: "s1", from: user, channel: "#big", modes: "o", relay: "relay:x:0" };

    replica.apply({ seq: 1, event: join });
    expect(replica.view("s1").members).toHaveLength(1);
    expect(replica.view("s1", false).members).toEqual([]);
  });
});

describe("Latest", () => {
  it("runs one at a time and folds requests made during a run into one more run", async () => {
    let runs = 0;
    let release = (): void => undefined;

    const latest = new Latest(async () => {
      runs += 1;
      await new Promise<void>((resolve) => (release = resolve));
    });

    const first = latest.request();

    await settle();
    latest.request();
    latest.request();
    const last = latest.request();

    await settle();
    expect(runs).toBe(1);
    release();
    await settle();
    expect(runs).toBe(2);
    release();
    await Promise.all([first, last]);
    expect(runs).toBe(2);
  });
});
