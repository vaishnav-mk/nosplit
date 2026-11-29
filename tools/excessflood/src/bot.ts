import { parse, parseSource } from "@nosplit/protocol";
import type { BotSpec, Region } from "./plan.ts";
import { DM, type Recorder } from "./stats.ts";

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
}

const WANTED_CAPS = ["echo-message", "draft/no-implicit-names"];
const PREFIX = "xf ";

export class Bot {
  private nick: string;
  private caps: string[] = [];
  private state: "dialing" | "registering" | "joining" | "joined" | "closed" = "dialing";
  private pending = new Set<string>();
  private inside = new Set<string>();
  private dialedAt = 0;
  private openedAt = 0;
  private welcomedAt = 0;
  private nextSmall = Infinity;
  private nextBig = Infinity;
  private nextDm = Infinity;
  private bigTurn = 0;
  private dmTurn = 0;
  private step = "";
  private seq = 0;
  link: Link | null = null;
  quitting = false;

  constructor(
    readonly spec: BotSpec,
    private readonly region: Region,
    private readonly rates: BotConfig,
    private readonly stats: Recorder,
  ) {
    this.nick = spec.nick;
  }

  dialing(now: number): void {
    this.dialedAt = now;
  }

  opened(link: Link, now: number): void {
    this.link = link;
    this.openedAt = now;
    this.state = "registering";
    this.stats.open++;
    this.stats.time("connect", now - this.dialedAt);
    link.send("CAP LS 302");
    link.send(`NICK ${this.nick}`);
    link.send(`USER ${this.nick} 0 * :excessflood`);
  }

  closed(reason: string): void {
    const was = this.state;
    this.state = "closed";
    this.link = null;

    // Our own shutdown keeps the counts as they stood, so final loss is computed against real membership.
    if (was === "closed" || this.quitting) return;

    if (was !== "dialing") this.stats.open--;

    if (was === "joining" || was === "joined") this.stats.registered--;

    if (was === "joined") this.stats.joined--;

    for (const channel of this.inside) this.stats.member(channel, -1);
    this.inside.clear();
    this.stats.disconnect(reason);
  }

  line(raw: string, now: number): void {
    const msg = parse(raw);

    if (msg === null || this.link === null) return;
    const link = this.link;
    const [p0 = "", p1 = "", p2 = "", p3 = ""] = msg.params;

    switch (msg.command) {
      case "PING":
        return link.send(`PONG :${p0}`);
      case "CAP":
        return this.cap(link, p1, p2 === "*" ? p3 : p2, p2 === "*");
      case "001":
        this.nick = p0;
        this.welcomedAt = now;
        this.state = "joining";
        this.stats.registered++;
        this.stats.time("register", now - this.openedAt);
        this.pending = new Set(this.channels());

        return link.send(`JOIN ${[...this.pending].join(",")}`);
      case "433":
      case "432":
        if (this.state === "registering") link.send(`NICK ${(this.nick = `${this.spec.nick}_${now % 1000}`)}`);

        return this.stats.error(`numeric:${msg.command}`);
      case "JOIN":
        return this.joined(parseSource(msg.source ?? "")?.nick ?? "", p0, now);
      case "PART":
      case "QUIT":
        return void this.stats.presence++;
      case "PRIVMSG":
        return this.privmsg(parseSource(msg.source ?? "")?.nick ?? "", p0, p1, now);
      case "ERROR":
        return this.stats.error(`ERROR ${p0}`);
      case "FAIL":
        return this.stats.error(`FAIL ${p0} ${p1}`);
    }

    if (/^[45]\d\d$/.test(msg.command)) this.stats.error(`numeric:${msg.command} ${msg.params.at(-1) ?? ""}`);
  }

  tick(now: number, sendFrom: number, sendUntil: number): void {
    if (this.state !== "joined" || this.link === null || now < sendFrom || now >= sendUntil) return;
    const { steps } = this.rates;
    const x = steps[Math.floor(((now - sendFrom) * steps.length) / (sendUntil - sendFrom))] ?? 1;
    const step = steps.length > 1 ? ` x${x}` : "";

    // A new step reschedules from now: at a low per-bot rate the next send could be hours away at the old rate.
    if (step !== this.step || (this.nextSmall === Infinity && this.nextBig === Infinity && this.nextDm === Infinity)) {
      const first = (rate: number, any: boolean): number => (rate > 0 && any ? now + Math.random() * (1000 / (rate * x)) : Infinity);

      this.step = step;
      this.nextSmall = first(this.rates.small, this.spec.small !== null);
      this.nextBig = first(this.rates.big, this.spec.big.length > 0);
      this.nextDm = first(this.rates.dm, this.spec.dm.length > 0);
    }

    for (; this.nextSmall <= now; this.nextSmall += 1000 / (this.rates.small * x)) this.say(this.link, this.spec.small ?? "", now);

    for (; this.nextBig <= now; this.nextBig += 1000 / (this.rates.big * x)) this.say(this.link, this.spec.big[this.bigTurn++ % this.spec.big.length] ?? "", now);

    for (; this.nextDm <= now; this.nextDm += 1000 / (this.rates.dm * x)) this.say(this.link, this.spec.dm[this.dmTurn++ % this.spec.dm.length] ?? "", now);
  }

  private channels(): string[] {
    return this.spec.small === null ? [...this.spec.big] : [this.spec.small, ...this.spec.big];
  }

  private say(link: Link, channel: string, now: number): void {
    link.send(`PRIVMSG ${channel} :${PREFIX}${now} ${this.region} ${this.nick}.${this.seq++}${this.step}`);
    this.stats.message(channel.startsWith("#") ? channel : DM);
  }

  private cap(link: Link, sub: string, list: string, more: boolean): void {
    if (sub === "LS") {
      this.caps.push(...list.split(" ").map((cap) => cap.split("=")[0] ?? ""));

      if (more) return;
      const want = WANTED_CAPS.filter((cap) => this.caps.includes(cap));

      return link.send(want.length > 0 ? `CAP REQ :${want.join(" ")}` : "CAP END");
    }

    if (sub === "ACK" || sub === "NAK") link.send("CAP END");
  }

  private joined(who: string, channel: string, now: number): void {
    if (who.toLowerCase() !== this.nick.toLowerCase()) return void this.stats.presence++;
    const name = [...this.pending].find((c) => c.toLowerCase() === channel.toLowerCase());

    if (name === undefined) return;
    this.pending.delete(name);
    this.inside.add(name);
    this.stats.member(name, 1);

    if (this.pending.size > 0 || this.state !== "joining") return;
    this.state = "joined";
    this.stats.joined++;
    this.stats.time("join", now - this.welcomedAt);
  }

  private privmsg(from: string, target: string, text: string, now: number): void {
    if (!text.startsWith(PREFIX)) return;
    const [sentAt = "", senderRegion = "", , step] = text.slice(PREFIX.length).split(" ");
    const latency = now - Number(sentAt);

    if (Number.isNaN(latency)) return;

    if (from.toLowerCase() === this.nick.toLowerCase()) return this.stats.time("echo", latency);
    const pair = `${step === undefined ? "" : `${step} `}${senderRegion}>${this.region}`;

    this.stats.delivered(this.rates.byChannel ? `${target.startsWith("#") ? target : DM} ${pair}` : pair, latency);
  }
}
