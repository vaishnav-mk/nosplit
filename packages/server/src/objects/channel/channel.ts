import { DurableObject } from "cloudflare:workers";
import { DurabilityAlarms } from "durability";

import { closeQuietly } from "../../shared/close.ts";
import { log } from "../../shared/log.ts";
import { restartIfOutdated, VERSION_HEADER } from "../../shared/version.ts";
import type { ChannelView, Topic } from "../../wire/events.ts";
import type { ChannelFrame, LinkFrame } from "../../wire/frames.ts";
import { applyOrFail } from "./failed.ts";
import { applyOp } from "./ops/index.ts";
import type { OpContext } from "./ops/types.ts";
import { SqlStore } from "./sql-store.ts";
import { planSweep } from "./sweep.ts";

const decoder = new TextDecoder();

export interface ChannelDebug {
  readonly view: ChannelView;
  readonly settings: readonly (readonly [string, string | null])[];
  readonly links: readonly string[];
}

// The single writer for one channel. Relays link in over hibernatable WebSockets tagged with the relay name.
export class Channel extends DurableObject<Env> {
  readonly #store: SqlStore;
  #published: Promise<void> = Promise.resolve();
  readonly #alarms = new DurabilityAlarms({ context: this.ctx, handlers: { sweep: () => this.#sweep() } });

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#store = new SqlStore(ctx.storage);
  }

  get #folded(): string {
    return this.ctx.id.name ?? "";
  }

  #context(): OpContext {
    return { store: this.#store, now: Date.now(), folded: this.#folded, id: crypto.randomUUID() };
  }

  #broadcast(frame: ChannelFrame): void {
    const data = JSON.stringify(frame);

    for (const ws of this.ctx.getWebSockets()) ws.send(data);
  }

  override fetch(request: Request): Response {
    const relay = request.headers.get("X-Relay") ?? "";

    if (request.headers.get("Upgrade") !== "websocket" || relay === "") return new Response("expected a relay link", { status: 426 });

    restartIfOutdated(this.ctx, this.env.VERSION, request.headers.get(VERSION_HEADER), `channel:${this.#folded}`);

    const { 0: client, 1: server } = new WebSocketPair();

    this.ctx.acceptWebSocket(server, [relay]);
    server.send(JSON.stringify({ t: "snapshot", view: this.view() } satisfies ChannelFrame));
    log("channel_link", { channel: this.#folded, relay });

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const frame: LinkFrame = JSON.parse(data instanceof ArrayBuffer ? decoder.decode(data) : data);
    const relay = this.ctx.getTags(ws)[0] ?? "";
    const before = this.#listed();
    const { items, reply } = applyOrFail(this.#context(), { sid: frame.sid, relay, op: frame.op });

    for (const item of items) this.#broadcast({ t: "event", item });

    ws.send(JSON.stringify({ t: "reply", id: frame.id, reply } satisfies ChannelFrame));

    // Awaited after the reply, so the object can't hibernate with the update unsent.
    if (before !== this.#listed()) await this.#publish();
  }

  override webSocketClose(ws: WebSocket, code: number): void {
    closeQuietly(ws, code);
    log("channel_unlink", { channel: this.#folded, relay: this.ctx.getTags(ws)[0] ?? "" });
    void this.#alarms.sweep(Date.now());
  }

  override webSocketError(ws: WebSocket, error: Error): void {
    log("channel_link_error", { channel: this.#folded, error: String(error) });
    this.webSocketClose(ws, 1011);
  }

  override async alarm(info?: AlarmInvocationInfo): Promise<void> {
    log("channel_alarm", { channel: this.#folded, retry: info?.isRetry ?? false });
    await this.#alarms.alarm(info);
  }

  view(): ChannelView {
    const raw = this.#store.setting("topic");
    const topic: Topic | null = raw === null ? null : JSON.parse(raw);

    const modes = this.#store.setting("modes") ?? "";

    return { name: this.#store.setting("name") ?? this.#folded, seq: this.#store.seq(), topic, members: this.#store.members(), modes };
  }

  // Debug: restart this object, dropping every relay link, to exercise reattach.
  restart(): void {
    log("channel_restart", { channel: this.#folded });
    this.ctx.abort("debug restart");
  }

  debug(): ChannelDebug {
    const settings = ["name", "modes", "key", "topic", "created"].map((key) => [key, this.#store.setting(key)] as const);
    const links = this.ctx.getWebSockets().flatMap((ws) => this.ctx.getTags(ws));

    return { view: this.view(), settings, links };
  }

  async #sweep(): Promise<void> {
    const now = Date.now();
    const linked = new Set(this.ctx.getWebSockets().flatMap((ws) => this.ctx.getTags(ws)));
    const plan = planSweep(this.#store.members(), linked, now);

    for (const sid of plan.detach) {
      const member = this.#store.member(sid);

      if (member !== null) this.#store.put({ ...member, detachedAt: now });
    }

    for (const sid of plan.reattach) {
      const member = this.#store.member(sid);

      if (member !== null) this.#store.put({ ...member, detachedAt: null });
    }

    for (const sid of plan.expire) {
      const { items } = applyOp(this.#context(), { sid, relay: "", op: { kind: "quit", id: `quit:${sid}`, reason: "Connection lost" } });

      for (const item of items) this.#broadcast({ t: "event", item });
    }

    log("channel_sweep", { channel: this.#folded, detached: plan.detach.length, expired: plan.expire.length });

    if (plan.expire.length > 0) await this.#publish();

    if (plan.next !== null) await this.#alarms.sweep(plan.next);
  }

  // What LIST shows of this channel; a change republishes it to Directory.
  #listed(): string {
    return JSON.stringify([this.#store.count(), this.#store.setting("topic"), this.#store.setting("modes")]);
  }

  // One update at a time, each sending the state as it is then: concurrent RPCs can land out of order, and a JOIN's
  // update arriving after the QUIT's remove left emptied channels in LIST.
  #publish(): Promise<void> {
    this.#published = this.#published.then(async () => {
      const view = this.view();
      const directory = this.env.DIRECTORY.getByName("directory");

      if (view.members.length === 0) await directory.remove(view.name);
      else await directory.update({ name: view.name, users: view.members.length, topic: view.topic?.text ?? "", secret: /[sp]/.test(view.modes ?? "") });
    }).catch((error: Error) => log("directory_failed", { channel: this.#folded, error: String(error) }));

    return this.#published;
  }
}
