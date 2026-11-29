import { setTimeout as sleep } from "node:timers/promises";

import { defined } from "@nosplit/protocol";

import { Client, SYNC_PREFIX } from "./client.ts";
import { StepKind, type ConnectStep, type RunConfig, type Scenario, type Transcript } from "./types.ts";

async function register(client: Client, step: ConnectStep, timeoutMs: number): Promise<void> {
  const done = client.waitFor((m) => ["001", "432", "433", "436", "ERROR"].includes(m.command), timeoutMs);

  if (step.caps.length > 0) {
    const listed = client.waitFor((m) => m.command === "CAP" && m.params[1] === "LS" && m.params[2] !== "*", timeoutMs);
    client.send("CAP LS 302");
    client.send(`NICK ${step.nick}`);
    client.send(`USER differ 0 * :Differ ${step.client}`);
    await listed;
    const answered = client.waitFor((m) => m.command === "CAP" && (m.params[1] === "ACK" || m.params[1] === "NAK"), timeoutMs);
    client.send(`CAP REQ :${step.caps.join(" ")}`);
    await answered;
    client.send("CAP END");
  } else {
    client.send(`NICK ${step.nick}`);
    client.send(`USER differ 0 * :Differ ${step.client}`);
  }

  await done;
}

// Runs every step in order. After each step, every live client round-trips a PING, then all
// clients must be quiet for settleMs: deliveries to other clients can trail the sender's PONG.
export async function runScenario(scenario: Scenario, config: RunConfig): Promise<Transcript[]> {
  const clients = new Map<string, Client>();
  let syncs = 0;

  try {
    for (const [index, step] of scenario.steps.entries()) {
      for (const client of clients.values()) {
        client.step = index;
      }

      if (step.kind === StepKind.Connect) {
        const client = await Client.open(config.target, config.timeoutMs);
        client.step = index;
        clients.set(step.client, client);
        await register(client, step, config.timeoutMs);
      } else {
        defined(clients.get(step.client), `${step.client} connects before it sends`).send(step.line);
      }

      const live = [...clients.values()].filter((client) => !client.closed);
      await Promise.all(live.map((client) => {
        syncs += 1;

        return client.sync(`${SYNC_PREFIX}${syncs}`, config.timeoutMs);
      }));
      const deadline = Date.now() + config.timeoutMs;

      while (Date.now() < deadline) {
        const idle = Date.now() - Math.max(...[...clients.values()].map((client) => client.lastActivity));

        if (idle >= config.settleMs) {
          break;
        }

        await sleep(config.settleMs - idle);
      }
    }
  } finally {
    for (const client of clients.values()) {
      client.close();
    }
  }

  return [...clients].map(([name, client]) => ({ client: name, serverName: client.serverName, lines: client.lines }));
}
