import * as v from "valibot";

export const REGIONS = ["wnam", "enam", "sam", "weur", "eeur", "apac", "oc", "afr", "me"] as const;

export type Region = (typeof REGIONS)[number];

const count = (min: number, max: number) => v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max));
const rate = v.pipe(v.number(), v.minValue(0), v.maxValue(100));

const RampSchema = v.object({
  start: count(1, 1_000_000),
  step: count(1, 1_000_000),
  max: count(1, 1_000_000),
  maxErrorRate: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(1)), 0.01),
  maxP99Ms: v.optional(v.pipe(v.number(), v.minValue(1)), 2000),
  maxLoss: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(1)), 0.01),
});

export const PlanSchema = v.object({
  label: v.pipe(v.string(), v.regex(/^[\w.-]{1,64}$/)),
  target: v.pipe(v.string(), v.regex(/^wss?:\/\/\S+$/)),
  via: v.optional(v.picklist(["fetch", "binding"]), "fetch"),
  bots: count(1, 1_000_000),
  botsPerSwarm: count(1, 5_000),
  regions: v.optional(v.pipe(v.array(v.picklist(REGIONS)), v.minLength(1)), [...REGIONS]),
  connectConcurrency: v.optional(count(1, 64), 6),
  // Pause between dial batches. Without it a swarm dials as fast as the target answers, and every big-channel
  // member joins within seconds: a join storm costs O(members^2) JOIN deliveries, which is a test of its own.
  dialEveryMs: v.optional(count(0, 60_000), 0),
  channels: v.object({
    smallSize: count(2, 1_000_000),
    big: v.optional(count(0, 100), 0),
    bigEvery: v.optional(count(1, 1_000_000), 1),
  }),
  rate: v.object({ small: rate, big: v.optional(rate, 0) }),
  warmupS: v.optional(count(1, 3600), 30),
  durationS: count(1, 3600),
  drainS: v.optional(count(1, 120), 5),
  ramp: v.optional(RampSchema),
});

export type Plan = v.InferOutput<typeof PlanSchema>;

export type Ramp = v.InferOutput<typeof RampSchema>;

export interface SwarmOrder {
  readonly runId: string;
  readonly tag: string;
  readonly swarm: number;
  readonly region: Region;
  readonly firstBot: number;
  readonly botCount: number;
  readonly startAt: number;
  readonly plan: Plan;
}

export interface BotSpec {
  readonly nick: string;
  readonly small: string;
  readonly big: readonly string[];
}

export interface RunWindow {
  readonly sendFrom: number;
  readonly sendUntil: number;
  readonly doneAt: number;
}

export function schedule(order: SwarmOrder): RunWindow {
  const sendFrom = order.startAt + order.plan.warmupS * 1000;
  const sendUntil = sendFrom + order.plan.durationS * 1000;

  return { sendFrom, sendUntil, doneAt: sendUntil + order.plan.drainS * 1000 };
}

export function orders(plan: Plan, runId: string, tag: string, startAt: number): SwarmOrder[] {
  const swarms = Math.ceil(plan.bots / plan.botsPerSwarm);
  const per = Math.ceil(plan.bots / swarms);

  return Array.from({ length: swarms }, (_, swarm) => ({
    runId,
    tag,
    swarm,
    region: plan.regions[swarm % plan.regions.length] ?? "wnam",
    firstBot: swarm * per,
    botCount: Math.min(per, plan.bots - swarm * per),
    startAt,
    plan,
  }));
}

export function botSpec(plan: Plan, tag: string, bot: number): BotSpec {
  const { smallSize, big, bigEvery } = plan.channels;
  const bigChannels: string[] = [];

  for (let k = 0; k < big; k++) if ((bot + k) % bigEvery === 0) bigChannels.push(`#xf-${tag}-b${k}`);

  return { nick: `xf${tag}${bot.toString(36)}`, small: `#xf-${tag}-s${Math.floor(bot / smallSize)}`, big: bigChannels };
}

export function stepPlans(plan: Plan): Plan[] {
  if (plan.ramp === undefined) return [plan];
  const steps: Plan[] = [];

  for (let bots = plan.ramp.start; bots <= plan.ramp.max; bots += plan.ramp.step) {
    steps.push({ ...plan, bots, label: `${plan.label}-${bots}` });
  }

  return steps;
}
