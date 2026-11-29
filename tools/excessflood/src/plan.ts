import { defined } from "@nosplit/protocol";
import * as v from "valibot";

export const Region = { Wnam: "wnam", Enam: "enam", Sam: "sam", Weur: "weur", Eeur: "eeur", Apac: "apac", Oc: "oc", Afr: "afr", Me: "me" } as const;

export type Region = (typeof Region)[keyof typeof Region];

export const REGIONS: readonly Region[] = Object.values(Region);

// Worker script names, each with a service binding in wrangler.jsonc. Production must be named explicitly.
export const Target = { DevLimits: "nosplit-dev-limits", Nosplit: "nosplit", Mock: "excessflood-mock" } as const;

export type Target = (typeof Target)[keyof typeof Target];

export const TARGETS: readonly Target[] = Object.values(Target);

// How swarms reach the target: public fetch, or the service binding.
export const Via = { Fetch: "fetch", Binding: "binding" } as const;

export type Via = (typeof Via)[keyof typeof Via];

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
  target: v.optional(v.picklist(TARGETS), Target.DevLimits),
  via: v.optional(v.picklist(Object.values(Via)), Via.Fetch),
  bots: count(1, 1_000_000),
  botsPerSwarm: count(1, 5_000),
  regions: v.optional(v.pipe(v.array(v.picklist(REGIONS)), v.minLength(1)), [...REGIONS]),
  connectConcurrency: v.optional(count(1, 64), 6),
  // Pause between dial batches. Without it a swarm dials as fast as the target answers, and every big-channel
  // member joins within seconds: a join storm costs O(members^2) JOIN deliveries, which is a test of its own.
  dialEveryMs: v.optional(count(0, 60_000), 0),
  channels: v.object({
    // 0: no small channels, only big ones.
    smallSize: count(0, 1_000_000),
    // Big channels are #<name>-b<k> instead of a fresh #xf-<tag>-b<k>, so a client can set them up first (src/op.ts).
    name: v.optional(v.pipe(v.string(), v.regex(/^[\w-]{1,40}$/))),
    big: v.optional(count(0, 100), 0),
    bigEvery: v.optional(count(1, 1_000_000), 1),
  }),
  // dm: messages per second per bot to other bots (BotSpec.dm), across relays.
  rate: v.object({ small: rate, big: v.optional(rate, 0), dm: v.optional(rate, 0) }),
  // Key delivery latency by channel as well as region pair: "#chan wnam>apac".
  latencyByChannel: v.optional(v.boolean(), false),
  // Split the send window into equal steps, each sending at rate x multiplier; latency is keyed by step ("x10 ...").
  rateSteps: v.optional(v.pipe(v.array(v.pipe(v.number(), v.minValue(0.001), v.maxValue(1000))), v.minLength(1), v.maxLength(10)), [1]),
  warmupS: v.optional(count(1, 3600), 30),
  durationS: count(1, 3600),
  drainS: v.optional(count(1, 120), 5),
  // Redials per bot after an unexpected close, with backoff; counted as reconnected, not as errors. 0: drops stay errors.
  reconnects: v.optional(count(0, 10), 3),
  // Seconds between client PINGs on each socket. Idle sockets from IAD/EWR swarms die with 1006 after 17-85 s; 0: no PINGs.
  keepaliveS: v.optional(count(0, 600), 15),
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
  readonly small: string | null;
  readonly big: readonly string[];
  // Other bots this one DMs, spread over the whole run.
  readonly dm: readonly string[];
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
    region: defined(plan.regions[swarm % plan.regions.length], "the schema requires a region"),
    firstBot: swarm * per,
    botCount: Math.min(per, plan.bots - swarm * per),
    startAt,
    plan,
  }));
}

const DM_PEERS = 8;

export function botSpec(plan: Plan, tag: string, bot: number): BotSpec {
  const { smallSize, big, bigEvery, name = `xf-${tag}` } = plan.channels;
  const bigChannels: string[] = [];

  for (let k = 0; k < big; k++) if ((bot + k) % bigEvery === 0) bigChannels.push(`#${name}-b${k}`);

  const nick = (n: number): string => `xf${tag}${n.toString(36)}`;
  const dm = plan.rate.dm > 0 && plan.bots > 1 ? Array.from({ length: DM_PEERS }, (_, k) => nick((bot + 1 + ((k * 7919 + bot * 104_729) % (plan.bots - 1))) % plan.bots)) : [];

  return { nick: nick(bot), small: smallSize === 0 ? null : `#xf-${tag}-s${Math.floor(bot / smallSize)}`, big: bigChannels, dm };
}

export function stepPlans(plan: Plan): Plan[] {
  if (plan.ramp === undefined) return [plan];
  const steps: Plan[] = [];

  for (let bots = plan.ramp.start; bots <= plan.ramp.max; bots += plan.ramp.step) {
    steps.push({ ...plan, bots, label: `${plan.label}-${bots}` });
  }

  return steps;
}

// Swarms per squad: the conductor's and each squad's fan-out on every status poll.
const SQUAD_SWARMS = 50;

// Each squad holds swarms of one region, so its merged reply is one SwarmStats.
export function squadsOf(list: readonly SwarmOrder[]): SwarmOrder[][] {
  const byRegion = Map.groupBy(list, (o) => o.region);

  return [...byRegion.values()].flatMap((group) => Array.from({ length: Math.ceil(group.length / SQUAD_SWARMS) }, (_, i) => group.slice(i * SQUAD_SWARMS, (i + 1) * SQUAD_SWARMS)));
}
