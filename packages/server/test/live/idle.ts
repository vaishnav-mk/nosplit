// Holds two clients in a channel for IDLE_SECONDS (default 150), answering server PINGs, then checks they still talk.
// Run it across a deploy to see what a deploy does to live connections.
import { Client } from "./client.ts";

const seconds = Number(process.env.IDLE_SECONDS ?? 150);
const tag = Math.floor(Math.random() * 1e6).toString(36);
const channel = `#idle-${tag}`;
const started = Date.now();
const step = (text: string) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s  ${text}`);
const clients = [await Client.connect("a"), await Client.connect("b")];

await Promise.all(clients.map((client, index) => client.register(`idle${index}${tag}`, ["server-time"])));

for (const client of clients) {
  client.send(`JOIN ${channel}`);
  await client.expect(/ 366 /);
}

step(`joined ${channel}`);

const pings = clients.map(async (client) => {
  while (Date.now() - started < seconds * 1000 && !client.closed) {
    const line = await client.expect(/^(?:\S+ )?PING |^ERROR/, seconds * 1000).catch(() => null);

    if (line === null) continue;

    step(`${client.name}: ${line}`);

    if (line.startsWith("ERROR")) break;

    client.send(`PONG ${line.split(" ").at(-1) ?? ""}`);
  }
});

await Promise.race([Promise.all(pings), new Promise((resolve) => setTimeout(resolve, seconds * 1000))]);

const [a, b] = clients;

if (a === undefined || b === undefined) throw new Error("two clients expected");

step(`closed after idle: a=${a.closed} b=${b.closed}`);

b.send(`PRIVMSG ${channel} :still here?`);

step(`a: ${await a.expect(/still here\?/)}`);

process.exit(0);
