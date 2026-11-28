// Restarts a channel object and then a relay under two connected clients; neither should see JOIN/PART/QUIT noise,
// and a message sent while a's relay is down is replayed to it. Needs DEBUG_TOKEN.
import { Client, debug } from "./client.ts";

const tag = Math.floor(Math.random() * 1e6).toString(36);
const channel = `#restart-${tag}`;
const started = Date.now();
const step = (text: string) => console.log(`${String(Date.now() - started).padStart(5)} ms  ${text}`);
const base = (process.env.IRC_URL ?? "wss://nosplit-dev-core.wishee.workers.dev/irc").replace(/^wss:/, "https:").replace(/\/irc$/, "");

const restart = async (path: string) => {
  const response = await fetch(`${base}/api/debug/${path}/restart`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.DEBUG_TOKEN ?? ""}` },
  });

  step(`restart ${path}: ${await response.text()}`);
};

const a = await Client.connect("a");
const b = await Client.connect("b");

await Promise.all([a.register(`ra${tag}`), b.register(`rb${tag}`)]);

for (const client of [a, b]) {
  client.send(`JOIN ${channel}`);
  await client.expect(/ 366 /);
}

await a.expect(/ JOIN /);

const members: { view: { members: { relay: string; user: { nick: string } }[] } } = JSON.parse(await debug(`channel/${encodeURIComponent(channel)}`));
const relayA = members.view.members.find((member) => member.user.nick === `ra${tag}`)?.relay ?? "";

step(`joined; a is on ${relayA}`);

await restart(`channel/${encodeURIComponent(channel)}`);

await new Promise((resolve) => setTimeout(resolve, 2500));

b.send(`PRIVMSG ${channel} :after channel restart`);

step(`a: ${await a.expect(/after channel restart/)}`);

await restart(`relay/${relayA}`);

b.send(`PRIVMSG ${channel} :while a's relay restarts`);

step(`a: ${await a.expect(/while a's relay restarts/, 15000)}`);

b.send(`PRIVMSG ${channel} :after relay restart`);

step(`a: ${await a.expect(/after relay restart/)}`);

a.send(`PRIVMSG ${channel} :a speaks again`);

step(`b: ${await b.expect(/a speaks again/)}`);

const noise = [...a.lines, ...b.lines].filter((line) => / (JOIN|PART|QUIT) /.test(line)).length;

step(`membership lines seen: ${noise} (3 joins expected)`);

for (const client of [a, b]) {
  client.send("QUIT");
  client.close();
}

process.exit(noise === 3 ? 0 : 1);
