import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { Bot } from "../src/swarm/bot.ts";
import { botSpec, orders, PlanSchema, schedule, stepPlans } from "../src/plan.ts";
import { Recorder } from "../src/metrics/stats.ts";

const plan = v.parse(PlanSchema, {
  label: "t",
  bots: 25,
  botsPerSwarm: 10,
  channels: { smallSize: 10, big: 2, bigEvery: 5 },
  rate: { small: 1, big: 2 },
  durationS: 10,
});

describe("plan", () => {
  it("fills defaults and rejects bad input", () => {
    expect(plan.via).toBe("fetch");
    expect(plan.target).toBe("nosplit-dev-limits");
    expect(v.parse(PlanSchema, { ...plan, target: "nosplit" }).target).toBe("nosplit");
    expect(plan.regions).toHaveLength(9);
    expect(v.safeParse(PlanSchema, { ...plan, bots: 0 }).success).toBe(false);
    expect(v.safeParse(PlanSchema, { ...plan, target: "wss://nosplit.wishee.workers.dev/irc" }).success).toBe(false);
    expect(v.safeParse(PlanSchema, { ...plan, regions: ["mars"] }).success).toBe(false);
  });

  it("splits bots across swarms and regions without gaps", () => {
    const list = orders(plan, "run", "abcd", 0);
    expect(list.map((o) => [o.firstBot, o.botCount, o.region])).toEqual([
      [0, 9, "wnam"],
      [9, 9, "enam"],
      [18, 7, "sam"],
    ]);
  });

  it("lays out small and big channels", () => {
    expect(botSpec(plan, "abcd", 0)).toEqual({ nick: "xfabcd0", small: "#xf-abcd-s0", big: ["#xf-abcd-b0"], dm: [] });
    expect(botSpec(plan, "abcd", 4).big).toEqual(["#xf-abcd-b1"]);
    expect(botSpec(plan, "abcd", 12)).toEqual({ nick: "xfabcdc", small: "#xf-abcd-s1", big: [], dm: [] });
    expect(botSpec({ ...plan, channels: { ...plan.channels, smallSize: 0, name: "aud" } }, "abcd", 0)).toEqual({ nick: "xfabcd0", small: null, big: ["#aud-b0"], dm: [] });
  });

  it("schedules warmup, sending and drain", () => {
    const [order] = orders(plan, "run", "abcd", 1000);
    expect(order && schedule(order)).toEqual({ sendFrom: 31_000, sendUntil: 41_000, doneAt: 46_000 });
  });

  it("expands ramp steps", () => {
    const ramped = v.parse(PlanSchema, { ...plan, ramp: { start: 100, step: 200, max: 500 } });
    expect(stepPlans(ramped).map((p) => [p.bots, p.label])).toEqual([
      [100, "t-100"],
      [300, "t-300"],
      [500, "t-500"],
    ]);
  });
});

describe("bot", () => {
  it("registers with caps, joins, sends and measures delivery", () => {
    const stats = new Recorder();
    const sent: string[] = [];
    const bot = new Bot(botSpec(plan, "abcd", 0), "weur", { small: 1, big: 0, dm: 0, byChannel: false, steps: [1], keepaliveMs: 0 }, stats);
    bot.dialing(0);
    bot.opened({ send: sent.push.bind(sent), close: () => undefined }, 50);
    bot.line(":srv CAP * LS * :multi-prefix echo-message", 60);
    bot.line(":srv CAP * LS :draft/no-implicit-names sasl=PLAIN", 61);
    expect(sent.at(-1)).toBe("CAP REQ :echo-message draft/no-implicit-names");
    bot.line(":srv CAP xfabcd0 ACK :echo-message draft/no-implicit-names", 62);
    bot.line(":srv 001 xfabcd0 :Welcome", 70);
    expect(sent.slice(-2)).toEqual(["CAP END", "JOIN #xf-abcd-s0,#xf-abcd-b0"]);
    bot.line(":xfabcd0!u@h JOIN #xf-abcd-s0", 80);
    expect(stats.joined).toBe(0);
    bot.line(":XFABCD0!u@h JOIN :#XF-abcd-b0", 90);
    expect([stats.open, stats.registered, stats.joined]).toEqual([1, 1, 1]);
    bot.line("PING :tok", 95);
    expect(sent.at(-1)).toBe("PONG :tok");

    bot.tick(2000, 1000, 3000);
    bot.tick(2999, 1000, 3000);
    expect(stats.sent).toBeGreaterThanOrEqual(1);
    expect(sent.at(-1)).toMatch(/^PRIVMSG #xf-abcd-s0 :xf \d+ weur xfabcd0\.0$/);

    bot.line(":other!u@h PRIVMSG #xf-abcd-s0 :xf 1900 apac other.3", 2000);
    bot.line(":xfabcd0!u@h PRIVMSG #xf-abcd-s0 :xf 1990 weur xfabcd0.0", 2000);
    bot.line(":srv 404 xfabcd0 #x :Cannot send to channel", 2000);
    const snap = stats.snapshot({ swarm: 0, swarms: 1, region: "weur", colo: "X", phase: "sending", bots: 1 });
    expect(snap.latency).toEqual([{ key: "apac>weur", h: { n: 1, max: 100, keys: [95], counts: [1] } }]);
    expect(snap.timings.map((t) => t.key)).toEqual(["connect", "register", "join", "echo"]);
    expect(snap.errors).toEqual([{ key: "numeric:404 Cannot send to channel", n: 1 }]);

    bot.closed("close:1006");
    expect([stats.open, stats.registered, stats.joined]).toEqual([0, 0, 0]);
    expect(snap.members.length).toBe(2);
    expect(stats.members.get("#xf-abcd-s0")).toBe(0);
    expect(stats.disconnects.get("close:1006")).toBe(1);
  });

  it("pings on the keepalive interval while the socket is open", () => {
    const sent: string[] = [];
    const bot = new Bot(botSpec(plan, "abcd", 0), "weur", { small: 0, big: 0, dm: 0, byChannel: false, steps: [1], keepaliveMs: 1000 }, new Recorder());
    bot.opened({ send: sent.push.bind(sent), close: () => undefined }, 0);
    bot.tick(999, 5000, 6000);
    bot.tick(1000, 5000, 6000);
    bot.tick(1500, 5000, 6000);
    expect(sent.filter((line) => line.startsWith("PING "))).toEqual(["PING :xf1000"]);
  });

  it("counts a redial that gets back into its channels as reconnected, without timing it again", () => {
    const stats = new Recorder();
    const sent: string[] = [];
    const bot = new Bot(botSpec({ ...plan, channels: { ...plan.channels, big: 0 } }, "abcd", 0), "weur", { small: 0, big: 0, dm: 0, byChannel: false, steps: [1], keepaliveMs: 0 }, stats);

    const join = (at: number) => {
      bot.opened({ send: sent.push.bind(sent), close: () => undefined }, at);
      bot.line(":srv 001 xfabcd0 :Welcome", at + 1);
      bot.line(":xfabcd0!u@h JOIN #xf-abcd-s0", at + 2);
    };

    join(0);
    expect(bot.closed("close:1006")).toBe(true);
    expect(bot.closed("close:1006")).toBe(false);
    join(100);
    expect([stats.open, stats.joined, stats.reconnected, bot.drops]).toEqual([1, 1, 1, 1]);
    expect(stats.timings.get("join")?.n).toBe(1);
    expect(stats.disconnects.get("close:1006")).toBe(1);
  });

  it("skips CAP REQ when nothing wanted is offered, and does not count its own quit", () => {
    const stats = new Recorder();
    const sent: string[] = [];
    const bot = new Bot(botSpec(plan, "abcd", 1), "oc", { small: 0, big: 0, dm: 0, byChannel: false, steps: [1], keepaliveMs: 0 }, stats);
    bot.opened({ send: sent.push.bind(sent), close: () => undefined }, 0);
    bot.line(":srv CAP * LS :sasl", 1);
    expect(sent.at(-1)).toBe("CAP END");
    bot.quitting = true;
    bot.closed("halt");
    expect(stats.disconnects.size).toBe(0);
    expect(stats.open).toBe(1);
  });

  it("reschedules at each rate step, so a slow first step can't hold back the next", () => {
    const stats = new Recorder();
    const bot = new Bot(botSpec(plan, "abcd", 0), "weur", { small: 0.0001, big: 0, dm: 0, byChannel: false, steps: [1, 100_000], keepaliveMs: 0 }, stats);
    bot.opened({ send: () => undefined, close: () => undefined }, 0);
    bot.line(":srv 001 xfabcd0 :Welcome", 1);
    bot.line(":xfabcd0!u@h JOIN #xf-abcd-s0", 2);
    bot.line(":xfabcd0!u@h JOIN #xf-abcd-b0", 2);

    for (let now = 1000; now < 3000; now += 10) bot.tick(now, 1000, 3000);
    expect(stats.sent).toBeGreaterThan(5);
  });

  it("DMs its peers and keys latency by channel when asked", () => {
    const dmPlan = { ...plan, rate: { small: 0, big: 0, dm: 1 }, latencyByChannel: true };
    const spec = botSpec(dmPlan, "abcd", 3);
    expect(spec.dm).toHaveLength(8);
    expect(spec.dm).not.toContain(spec.nick);
    const stats = new Recorder();
    const sent: string[] = [];
    const bot = new Bot(spec, "weur", { ...dmPlan.rate, byChannel: true, steps: [1, 10], keepaliveMs: 0 }, stats);
    bot.opened({ send: sent.push.bind(sent), close: () => undefined }, 0);
    bot.line(":srv 001 xfabcd3 :Welcome", 1);
    bot.line(":xfabcd3!u@h JOIN #xf-abcd-s0", 2);
    bot.tick(2000, 1000, 3000);
    bot.tick(2999, 1000, 3000);
    expect(sent.at(-1)).toMatch(/^PRIVMSG \w+ :xf \d+ weur xfabcd3\.\d+ x10$/);
    expect(spec.dm).toContain(sent.at(-1)?.split(" ")[1]);
    bot.line(":other!u@h PRIVMSG xfabcd3 :xf 1900 apac other.3 x10", 2000);
    bot.line(":other!u@h PRIVMSG #xf-abcd-s0 :xf 1900 apac other.4", 2000);
    const snap = stats.snapshot({ swarm: 0, swarms: 1, region: "weur", colo: "X", phase: "sending", bots: 1 });
    expect(snap.latency.map((l) => l.key)).toEqual(["@dm x10 apac>weur", "#xf-abcd-s0 apac>weur"]);
    expect(snap.sentBy[0]?.key).toBe("@dm");
    bot.line(":other!u@h JOIN #xf-abcd-s0", 2001);
    bot.line(":other!u@h QUIT :bye", 2002);
    expect(stats.presence).toBe(2);
  });
});
