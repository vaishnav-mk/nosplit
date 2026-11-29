// Wall-clock latency of registration and joins, measured at the client.
// IRC_URL=wss://nosplit-dev-scale.wishee.workers.dev/irc ROUNDS=10 node packages/server/test/live/latency.ts
import { Client } from "./client.ts";

const rounds = Number(process.env.ROUNDS ?? 10);

// TAG reuses nicks and channels from an earlier run, to compare warm objects with new ones.
const tag = process.env.TAG ?? Math.floor(Math.random() * 1e6).toString(36);
const samples = new Map<string, number[]>();

function record(name: string, ms: number): void {
  samples.set(name, [...(samples.get(name) ?? []), ms]);
}

function quantile(values: readonly number[], q: number): number {
  const sorted = values.toSorted((x, y) => x - y);

  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
}

async function timed<T>(name: string, work: () => Promise<T>): Promise<T> {
  const start = performance.now();
  const result = await work();

  record(name, performance.now() - start);

  return result;
}

for (let round = 0; round < rounds; round += 1) {
  const channel = `#lat-${tag}-${round}`;
  const a = await timed("ws open", () => Client.connect("a"));
  const b = await Client.connect("b");

  await timed("register (CAP LS 302 .. 376)", () => a.register(`la${tag}${round}`, ["server-time"]));
  await b.register(`lb${tag}${round}`);

  await timed("join new channel (JOIN .. 366)", async () => {
    a.send(`JOIN ${channel}`);
    await a.expect(/ 366 /);
  });

  await timed("join existing channel", async () => {
    b.send(`JOIN ${channel}`);
    await b.expect(/ 366 /);
  });

  await timed("channel message a -> b", async () => {
    a.send(`PRIVMSG ${channel} :ping ${round}`);
    await b.expect(new RegExp(`:ping ${round}$`));
  });

  await timed("NAMES", async () => {
    b.send(`NAMES ${channel}`);
    await b.expect(/ 366 /);
  });

  for (const client of [a, b]) client.send("QUIT");

  await Promise.all([a.expect(/^ERROR/), b.expect(/^ERROR/)]);
  a.close();
  b.close();
}

console.log(`${rounds} rounds against ${process.env.IRC_URL ?? "default"}`);

for (const [name, values] of samples) {
  console.log(`${name.padEnd(32)} p50 ${quantile(values, 0.5).toFixed(0).padStart(5)} ms  p90 ${quantile(values, 0.9).toFixed(0).padStart(5)} ms  max ${Math.max(...values).toFixed(0).padStart(5)} ms`);
}
