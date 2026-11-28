// Two clients register, join, talk, change nicks and quit; a third on a different relay sees all of it.
// node packages/server/test/live/scenario.ts   (DEBUG_TOKEN=... to place the third client on another relay)
import { Client, debug } from "./client.ts";

const tag = Math.floor(Math.random() * 1e6).toString(36);
const channel = `#scenario-${tag}`;
const nicks = { a: `alice${tag}`, b: `bob${tag}`, c: `carol${tag}` };
const caps = ["server-time", "echo-message", "message-tags"];
const started = Date.now();
const step = (text: string) => console.log(`${String(Date.now() - started).padStart(5)} ms  ${text}`);

async function relayOf(nick: string): Promise<string | null> {
  if (process.env.DEBUG_TOKEN === undefined) return null;

  const view: { view: { members: { relay: string; user: { nick: string } }[] } } = JSON.parse(await debug(`channel/${encodeURIComponent(channel)}`));

  return view.view.members.find((member) => member.user.nick === nick)?.relay ?? null;
}

const a = await Client.connect("a");
const b = await Client.connect("b");

await Promise.all([a.register(nicks.a, caps), b.register(nicks.b)]);

step(`registered ${nicks.a} and ${nicks.b}`);

a.send(`JOIN ${channel}`);

await a.expect(new RegExp(`^@time=\\S+ :${nicks.a}!\\S+ JOIN ${channel}$`));

step(`a: ${await a.expect(/ 353 /)}`);

await a.expect(/ 366 /);

b.send(`JOIN ${channel}`);

await b.expect(/ JOIN /);

step(`b: ${await b.expect(/ 353 /)}`);

step(`a sees ${await a.expect(new RegExp(`:${nicks.b}!\\S+ JOIN ${channel}`))}`);

a.send(`TOPIC ${channel} :nosplit live scenario`);

step(`b sees ${await b.expect(/ TOPIC /)}`);

a.send(`PRIVMSG ${channel} :hello from a`);

step(`b sees ${await b.expect(/PRIVMSG \S+ :hello from a/)}`);

step(`a echo ${await a.expect(/msgid=.* PRIVMSG \S+ :hello from a/)}`);

b.send(`PRIVMSG ${nicks.a} :psst`);

step(`a dm ${await a.expect(new RegExp(`PRIVMSG ${nicks.a} :?psst`))}`);

b.send(`PRIVMSG nobody${tag} :hello?`);

step(`b ${await b.expect(/ 401 /)}`);

// The third client: retry until it lands on a relay other than a's (needs DEBUG_TOKEN to tell).
let c = await Client.connect("c");
const relayA = await relayOf(nicks.a);

for (let attempt = 0; ; attempt += 1) {
  await c.register(nicks.c);
  c.send(`JOIN ${channel}`);
  await c.expect(/ 366 /);

  const relayC = await relayOf(nicks.c);

  if (relayA === null || relayC !== relayA || attempt >= 8) {
    step(`c joined via ${relayC ?? "unknown relay"} (a is on ${relayA ?? "unknown"})`);
    break;
  }

  c.send("QUIT");
  await c.expect(/^ERROR/);
  c.close();
  c = await Client.connect("c");
}

step(`c names ${c.lines.findLast((line) => / 353 /.test(line)) ?? ""}`);

c.send(`TOPIC ${channel}`);

step(`c topic ${await c.expect(/ 332 /)}`);

a.send(`PRIVMSG ${channel} :to everyone`);

step(`c sees ${await c.expect(/PRIVMSG \S+ :to everyone/)}`);

b.send(`NICK robert${tag}`);

step(`b own ${await b.expect(/ NICK /)}`);

step(`a sees ${await a.expect(/ NICK /)}`);

step(`c sees ${await c.expect(/ NICK /)}`);

c.send(`PRIVMSG robert${tag} :cross-relay dm`);

step(`b dm ${await b.expect(/:cross-relay dm/)}`);

c.send(`WHO ${channel}`);

await c.expect(/ 352 /);

await c.expect(/ 315 /);

c.send(`WHOIS ${nicks.a}`);

step(`c whois ${await c.expect(/ 311 /)}`);

a.send("QUIT :leaving now");

step(`b sees ${await b.expect(/ QUIT :Quit: leaving now/)}`);

step(`c sees ${await c.expect(/ QUIT :Quit: leaving now/)}`);

b.send(`PART ${channel} :bye`);

step(`c sees ${await c.expect(/ PART /)}`);

const duplicates = await c.count(/ QUIT /, 500);

for (const client of [b, c]) {
  client.send("QUIT");
  await client.expect(/^ERROR/);
  client.close();
}

a.close();

step(duplicates === 0 ? "ok: no duplicate QUIT" : `FAIL: ${duplicates} duplicate QUIT lines`);

process.exit(duplicates === 0 ? 0 : 1);
