// Fresh registrations in a loop, some concurrent, to catch cold-path timeouts right after a deploy.
// IRC_URL=wss://nosplit-dev-presence.wishee.workers.dev/irc COUNT=300 CONCURRENCY=10 node packages/server/test/live/registrations.ts
import { Client } from "./client.ts";

const count = Number(process.env.COUNT ?? 300);
const concurrency = Number(process.env.CONCURRENCY ?? 10);
const tag = Math.floor(Math.random() * 1e6).toString(36);

// HOLD=1 keeps every session open until the end, so relays hold sockets when a deploy restarts them.
const hold = process.env.HOLD === "1";
const held: Client[] = [];
const times: number[] = [];
const failures: string[] = [];
let next = 0;

function quantile(values: readonly number[], q: number): number {
  const sorted = values.toSorted((x, y) => x - y);

  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
}

async function worker(): Promise<void> {
  while (next < count) {
    const index = next;

    next += 1;

    const nick = `r${tag}${index}`;
    const client = await Client.connect(nick).catch(() => null);

    if (client === null) {
      failures.push(`${nick}: connect failed`);
      continue;
    }

    const started = performance.now();

    client.send(`NICK ${nick}`);
    client.send(`USER ${nick} 0 * :${nick}`);

    try {
      const line = await client.expect(/ (001|263|451|433) /, 15_000);

      if (!line.includes(" 001 ")) throw new Error(line);

      await client.expect(/ 376 /, 15_000);
      times.push(performance.now() - started);
    } catch (error) {
      failures.push(`${nick} after ${(performance.now() - started).toFixed(0)} ms at ${new Date().toISOString()}: ${String(error).split("\n")[0]}`);
    }

    if (hold) held.push(client);
    else {
      client.send("QUIT");
      client.close();
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));

for (const client of held) client.close();

console.log(`${count} registrations, concurrency ${concurrency}, against ${process.env.IRC_URL ?? "default"}`);

console.log(`NICK..376 p50 ${quantile(times, 0.5).toFixed(0)} ms  p90 ${quantile(times, 0.9).toFixed(0)} ms  p99 ${quantile(times, 0.99).toFixed(0)} ms  max ${Math.max(...times).toFixed(0)} ms`);

console.log(`failures ${failures.length}`);

for (const failure of failures) console.log(`  ${failure}`);
