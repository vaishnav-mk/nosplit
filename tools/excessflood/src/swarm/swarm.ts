import { DurableObject } from "cloudflare:workers";
import { Phase, Recorder, type SwarmStats } from "../metrics/stats.ts";
import { botSpec, schedule, Target, Via, type RunWindow, type SwarmOrder } from "../plan.ts";
import { Bot } from "./bot.ts";

const TICK_MS = 100;
const DIAL_TIMEOUT_MS = 15_000;
const decoder = new TextDecoder();

// Tags drops with the isolate that saw them; set on first use, since global scope can't generate randomness.
let isolate = "";

export class Swarm extends DurableObject<Env> {
  private order: SwarmOrder | null = null;
  private when: RunWindow = { sendFrom: 0, sendUntil: 0, doneAt: 0 };
  private bots: Bot[] = [];
  private recorder = new Recorder();
  private phase: Phase = Phase.Stopped;
  private colo = "?";
  private timer: ReturnType<typeof setInterval> | undefined;
  // Dropped bots and when to redial them.
  private due = new Map<Bot, number>();

  async start(order: SwarmOrder): Promise<void> {
    this.halt(Phase.Stopped);
    this.order = order;
    this.when = schedule(order);
    this.recorder = new Recorder();
    this.due = new Map();
    this.phase = Phase.Connecting;
    const config = { ...order.plan.rate, byChannel: order.plan.latencyByChannel, steps: order.plan.rateSteps, keepaliveMs: order.plan.keepaliveS * 1000 };
    this.bots = Array.from({ length: order.botCount }, (_, i) => new Bot(botSpec(order.plan, order.tag, order.firstBot + i), order.region, config, this.recorder));
    this.timer = setInterval(() => this.tick(), TICK_MS);
    await this.ctx.storage.setAlarm(Date.now() + 10_000);
    void this.launch(order);
  }

  stats(): SwarmStats {
    const order = this.order;

    // An idle swarm is evicted soon after its run; the last snapshot outlives it.
    if (order === null) return this.ctx.storage.kv.get<SwarmStats>("final") ?? this.recorder.snapshot({ swarm: -1, swarms: 1, region: "?", colo: "?", phase: Phase.Stopped, bots: 0 });
    const head = { swarm: order?.swarm ?? -1, swarms: 1, region: order?.region ?? "?", colo: this.colo, phase: this.phase, bots: this.bots.length };

    return this.recorder.snapshot(head);
  }

  stop(): SwarmStats {
    if (this.phase !== Phase.Done && this.order !== null) this.halt(Phase.Stopped);

    return this.stats();
  }

  override async alarm(): Promise<void> {
    if (this.phase === Phase.Connecting || this.phase === Phase.Sending || this.phase === Phase.Draining) await this.ctx.storage.setAlarm(Date.now() + 10_000);
  }

  private async launch(order: SwarmOrder): Promise<void> {
    const trace = await fetch("https://cloudflare.com/cdn-cgi/trace").then((r) => r.text(), () => "");
    this.colo = /colo=(\w+)/.exec(trace)?.[1] ?? "?";
    isolate ||= crypto.randomUUID().slice(0, 8);
    // A random first offset spreads every swarm's dials evenly over each dialEveryMs, instead of all at once.
    await scheduler.wait(Math.max(0, order.startAt - Date.now()) + Math.random() * order.plan.dialEveryMs);
    const self = this.env.SWARM.get(this.ctx.id);
    const batch = order.plan.connectConcurrency;

    // Outbound connections are capped per invocation, so each batch dials from its own incoming RPC.
    for (let from = 0; from < this.bots.length && this.order === order && (this.phase === Phase.Connecting || this.phase === Phase.Sending); from += batch) {
      try {
        await self.dialBatch(order.runId, from, from + batch);
      } catch (error) {
        this.recorder.error(`batch:${String(error)}`);
      }

      await scheduler.wait(order.plan.dialEveryMs);
    }
  }

  async dialBatch(runId: string, from: number, to: number): Promise<void> {
    const order = this.order;

    if (order === null || order.runId !== runId) return;
    await Promise.all(this.bots.slice(from, to).map((bot) => this.dial(order, bot)));
  }

  private async dial(order: SwarmOrder, bot: Bot): Promise<void> {
    const { target, via } = order.plan;
    const url = `https://${target}.wishee.workers.dev/irc`;
    const headers = new Headers({ Upgrade: "websocket", "Sec-WebSocket-Protocol": "text.ircv3.net" });

    const { binding, token } = {
      [Target.Nosplit]: { binding: this.env.NOSPLIT, token: this.env.LOADTEST_TOKEN_NOSPLIT },
      [Target.DevLimits]: { binding: this.env.DEV_LIMITS, token: this.env.LOADTEST_TOKEN_DEV_LIMITS },
      [Target.Mock]: { binding: this.env.MOCK, token: "" },
    }[target];

    // A binding call carries no request.cf, so nosplit would put every bot in one region; the token lets us name it.
    if (via === Via.Binding && token !== "") {
      headers.set("X-Loadtest-Token", token);
      headers.set("X-Loadtest-Region", order.region);
    }

    const init = { headers };
    // An abort signal would also kill the open socket later, so time out with a race instead.
    const timeout = scheduler.wait(DIAL_TIMEOUT_MS).then(() => null);
    bot.dialing(Date.now());

    try {
      const res = await Promise.race([via === Via.Binding ? binding.fetch(url, init) : fetch(url, init), timeout]);

      if (res === null) return this.recorder.error("connect:timeout");
      const ws = res.webSocket;

      if (ws === null) return this.recorder.error(`connect:http ${res.status}`);
      ws.accept();
      ws.addEventListener("message", (e) => bot.line(e.data instanceof ArrayBuffer ? decoder.decode(e.data) : e.data, Date.now()));
      ws.addEventListener("close", (e) => {
        if (!bot.closed(`close:${e.code} ${this.colo} ${e.reason}`)) return;
        this.recorder.drop({ at: Date.now(), openMs: Date.now() - bot.openedAt, swarm: order.swarm, colo: this.colo, isolate });

        // Backoff 1, 2, 4 ... s plus jitter, so a swarm-wide drop doesn't come back as a join storm.
        if (bot.drops <= order.plan.reconnects) this.due.set(bot, Date.now() + 1000 * 2 ** (bot.drops - 1) + Math.random() * 1000);
      });
      ws.addEventListener("error", (e) => bot.quitting || this.recorder.error(`ws:${e.message}`));

      const send = (line: string) => {
        try {
          ws.send(line);
        } catch (error) {
          this.recorder.error(`send:${String(error)}`);
        }
      };

      bot.opened({ send, close: () => ws.close(1000, "excessflood done") }, Date.now());
    } catch (error) {
      this.recorder.error(`connect:${String(error)}`);
    }
  }

  // Redials go out from the tick's context: dialing from the close handler nests one RPC deeper per drop, and a
  // bot dropped twice hit "Subrequest depth limit exceeded".
  // shortcut: a redial that fails to connect is an error and not retried, fine while drops are 1-10% of bots.
  private async redial(order: SwarmOrder, bot: Bot): Promise<void> {
    const index = this.bots.indexOf(bot);

    try {
      await this.env.SWARM.get(this.ctx.id).dialBatch(order.runId, index, index + 1);
    } catch (error) {
      this.recorder.error(`redial:${String(error)}`);
    }
  }

  private tick(): void {
    const now = Date.now();
    const { sendFrom, sendUntil, doneAt } = this.when;

    for (const bot of this.bots) bot.tick(now, sendFrom, sendUntil);

    for (const [bot, at] of this.due) {
      if (at > now || this.order === null) continue;
      this.due.delete(bot);

      if (now < sendUntil) void this.redial(this.order, bot);
    }

    if (now >= doneAt) return this.halt(Phase.Done);
    this.phase = now < sendFrom ? Phase.Connecting : now < sendUntil ? Phase.Sending : Phase.Draining;
  }

  private halt(phase: Phase): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.phase = phase;

    if (this.order !== null) this.ctx.storage.kv.put("final", this.stats());

    for (const bot of this.bots) {
      bot.quitting = true;
      bot.link?.send("QUIT :excessflood");
      bot.link?.close();
      bot.closed("halt");
    }
  }
}
