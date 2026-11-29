import { log } from "../../../shared/log.ts";

// Load reports drive Pool scale-out, so they keep up with a ramp.
const REPORT_EVERY_MS = 10_000;

// A relay's session count, reported to Pool at most every REPORT_EVERY_MS. An alarm repeats it while anyone is connected.
export class LoadReports {
  readonly #ctx: DurableObjectState;
  readonly #env: Env;
  readonly #relay: string;
  #reportedAt = 0;

  constructor(ctx: DurableObjectState, env: Env, relay: string) {
    this.#ctx = ctx;
    this.#env = env;
    this.#relay = relay;
  }

  // `now` skips the throttle: the alarm.
  report(now = false): void {
    if (!now && Date.now() - this.#reportedAt < REPORT_EVERY_MS) return;

    this.#reportedAt = Date.now();

    const sessions = this.#ctx.getWebSockets().length;

    const reported = this.#env.POOL.getByName("pool")
      .report(this.#relay, sessions)
      .catch((error) => log("report_failed", { relay: this.#relay, error: String(error) }));

    const scheduled = sessions > 0 ? this.#ctx.storage.setAlarm(Date.now() + REPORT_EVERY_MS) : Promise.resolve();

    this.#ctx.waitUntil(Promise.all([reported, scheduled]));
  }
}
