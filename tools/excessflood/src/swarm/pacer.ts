import { defined } from "@nosplit/protocol";
import { DM, type Recorder } from "../metrics/stats.ts";
import type { BotSpec, Region } from "../plan.ts";

export interface Link {
  send(line: string): void;
  close(): void;
}

// Messages per second per bot by kind, and whether delivery latency is keyed by channel too.
export interface BotConfig {
  readonly small: number;
  readonly big: number;
  readonly dm: number;
  readonly byChannel: boolean;
  // Rate multipliers over equal parts of the send window (plan.rateSteps).
  readonly steps: readonly number[];
  // Client PING interval, 0 for none. An idle socket can be cut (docs/notes/flood.md, "1006 drops").
  readonly keepaliveMs: number;
}

export const PREFIX = "xf ";

// One bot's send schedule: when its next small, big and DM message is due, at the current rate step.
export class Pacer {
  private nextSmall = Infinity;
  private nextBig = Infinity;
  private nextDm = Infinity;
  private bigTurn = 0;
  private dmTurn = 0;
  private step = "";
  private seq = 0;

  constructor(
    private readonly spec: BotSpec,
    private readonly region: Region,
    private readonly rates: BotConfig,
    private readonly stats: Recorder,
  ) {}

  tick(link: Link, nick: string, now: number, sendFrom: number, sendUntil: number): void {
    const { steps } = this.rates;
    const x = defined(steps[Math.floor(((now - sendFrom) * steps.length) / (sendUntil - sendFrom))], "ticks fall inside the send window and rateSteps is non-empty");
    const step = steps.length > 1 ? ` x${x}` : "";

    // A new step reschedules from now: at a low per-bot rate the next send could be hours away at the old rate.
    if (step !== this.step || (this.nextSmall === Infinity && this.nextBig === Infinity && this.nextDm === Infinity)) {
      const first = (rate: number, any: boolean): number => (rate > 0 && any ? now + Math.random() * (1000 / (rate * x)) : Infinity);

      this.step = step;
      this.nextSmall = first(this.rates.small, this.spec.small !== null);
      this.nextBig = first(this.rates.big, this.spec.big.length > 0);
      this.nextDm = first(this.rates.dm, this.spec.dm.length > 0);
    }

    for (; this.nextSmall <= now; this.nextSmall += 1000 / (this.rates.small * x)) this.say(link, nick, this.spec.small ?? "", now);

    for (; this.nextBig <= now; this.nextBig += 1000 / (this.rates.big * x)) this.say(link, nick, this.spec.big[this.bigTurn++ % this.spec.big.length] ?? "", now);

    for (; this.nextDm <= now; this.nextDm += 1000 / (this.rates.dm * x)) this.say(link, nick, this.spec.dm[this.dmTurn++ % this.spec.dm.length] ?? "", now);
  }

  private say(link: Link, nick: string, channel: string, now: number): void {
    link.send(`PRIVMSG ${channel} :${PREFIX}${now} ${this.region} ${nick}.${this.seq++}${this.step}`);
    this.stats.message(channel.startsWith("#") ? channel : DM);
  }
}
