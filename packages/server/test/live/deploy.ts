// Two clients join; DEPLOY_CMD deploys a new version; then new clients dial in. A code-only deploy leaves the relays
// running (deferred code updates); one that bumps WIRE_VERSION makes them restart. Either way the old clients must
// keep talking with no JOIN/PART/QUIT.
// DEPLOY_CMD="npx wrangler deploy ..." IRC_URL=wss://<worker>.workers.dev/irc node test/live/deploy.ts
import { execSync } from "node:child_process";

import { Client } from "./client.ts";

const tag = Math.floor(Math.random() * 1e6).toString(36);
const channel = `#deploy-${tag}`;
const started = Date.now();
const step = (text: string) => console.log(`${String(Date.now() - started).padStart(6)} ms  ${text}`);
const old = [await Client.connect("a"), await Client.connect("b")];

await Promise.all(old.map((client, index) => client.register(`d${index}${tag}`)));

for (const client of old) {
  client.send(`JOIN ${channel}`);
  await client.expect(/ 366 /);
}

step("a and b joined on the old version");

const marks = old.map((client) => client.lines.length);

execSync(process.env.DEPLOY_CMD ?? "true", { stdio: "inherit" });

step("deployed");

const fresh: Client[] = [];

// New sessions spread over the region's relays by sid, so a few reach all of them.
for (let index = 0; index < 6; index += 1) {
  const client = await Client.connect(`n${index}`);

  await client.register(`n${index}${tag}`);
  client.send(`JOIN ${channel}`);
  await client.expect(/ 366 /, 20_000);
  fresh.push(client);
}

step("new clients joined");

await new Promise((resolve) => setTimeout(resolve, 3000));

for (const [index, client] of old.entries()) {
  const other = old[1 - index];

  client.send(`PRIVMSG ${channel} :still here ${index}`);
  step(`${other?.name ?? ""} got ${await other?.expect(new RegExp(`:still here ${index}$`), 20_000)}`);
}

// After the deploy, the old clients may see the new ones join, but nothing about each other.
const noise = old.flatMap((client, index) => client.lines.slice(marks[index]).filter((line) => new RegExp(`^(@\\S+ )?:d[01]${tag}!\\S+ (JOIN|PART|QUIT) `).test(line)));

for (const client of [...old, ...fresh]) client.close();

step(noise.length === 0 ? "ok: no membership noise for the old clients" : `FAIL: ${noise.join(" | ")}`);

process.exit(noise.length === 0 ? 0 : 1);
