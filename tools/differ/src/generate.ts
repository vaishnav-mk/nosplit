import { defined } from "@nosplit/protocol";

import { StepKind, type Namer, type Scenario, type Step } from "./types.ts";

// mulberry32: tiny, seedable, good enough to pick commands.
export function rng(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CAP_SETS: readonly (readonly string[])[] = [[], [], [], ["multi-prefix"], ["userhost-in-names"], ["extended-join"], ["away-notify"], ["echo-message"], ["multi-prefix", "extended-join", "echo-message"]];
const WORDS = ["hello", "there", "nosplit", "ergo", "split", "never", "relay", "channel", "ping", "ok"];
const WEIGHTS: readonly (readonly [string, number])[] = [["JOIN", 4], ["PART", 1], ["PRIVMSG", 4], ["NOTICE", 1], ["NICK", 1], ["TOPIC", 2], ["MODE", 3], ["KICK", 1], ["NAMES", 1], ["WHO", 1], ["WHOIS", 1], ["QUIT", 1]];
const TOTAL_WEIGHT = WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0);

interface Actor {
  readonly client: string;
  nick: string;
  live: boolean;
}

// A random scenario over 2-4 clients and two channels. The generator does not model server
// state: commands may fail (not on channel, nick in use), and both targets see the same failures.
export function generateScenario(seed: number, name: Namer, length = 20): Scenario {
  const random = rng(seed);

  const pick = <T>(items: readonly T[]): T => {
    return defined(items[Math.floor(random() * items.length)], "pick from a non-empty list");
  };

  const actors: Actor[] = Array.from({ length: 2 + Math.floor(random() * 3) }, (_, i) => ({ client: `c${i + 1}`, nick: name(`n${i + 1}`), live: true }));
  const channels = [`#${name("a")}`, `#${name("b")}`];
  const steps: Step[] = actors.map((actor) => ({ kind: StepKind.Connect, client: actor.client, nick: actor.nick, caps: pick(CAP_SETS) }));
  const text = (): string => Array.from({ length: 1 + Math.floor(random() * 4) }, () => pick(WORDS)).join(" ");
  let renames = 0;

  while (steps.length < actors.length + length) {
    const live = actors.filter((actor) => actor.live);
    const actor = pick(live);
    const channel = pick(channels);
    const other = pick(actors).nick;
    let roll = random() * TOTAL_WEIGHT;
    const command = WEIGHTS.find(([, weight]) => (roll -= weight) < 0)?.[0] ?? "JOIN";

    const send = (line: string): void => {
      steps.push({ kind: StepKind.Send, client: actor.client, line });
    };

    switch (command) {
      case "JOIN":
        send(`JOIN ${channel}`);
        break;
      case "PART":
        send(random() < 0.5 ? `PART ${channel}` : `PART ${channel} :${text()}`);
        break;
      case "PRIVMSG":
      case "NOTICE":
        send(`${command} ${random() < 0.7 ? channel : other} :${text()}`);
        break;
      case "NICK":
        renames += 1;
        actor.nick = name(`${actor.client}r${renames}`);
        send(`NICK ${actor.nick}`);
        break;
      case "TOPIC":
        send(random() < 0.3 ? `TOPIC ${channel}` : `TOPIC ${channel} :${text()}`);
        break;
      case "MODE":
        send(`MODE ${channel}${pick(["", " +n", " -n", " +t", " -t", " +m", " -m", " +i", " -i", " +s", ` +o ${other}`, ` -o ${other}`, ` +v ${other}`, ` -v ${other}`, " +k sekrit", " -k sekrit", " +l 5", " -l", " +b"])}`);
        break;
      case "KICK":
        send(`KICK ${channel} ${other} :${text()}`);
        break;
      case "NAMES":
      case "WHO":
        send(`${command} ${channel}`);
        break;
      case "WHOIS":
        send(`WHOIS ${other}`);
        break;
      default:
        // QUIT only while at least two other clients remain, so the scenario keeps an audience.
        if (live.length > 2) {
          actor.live = false;
          send(`QUIT :${text()}`);
        }
    }
  }

  return { name: `random-${seed}`, steps };
}
