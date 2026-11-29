import { defined } from "@nosplit/protocol";
import { DurableObject } from "cloudflare:workers";
import { DurabilityAlarms } from "durability";

import { log } from "../../shared/log.ts";
import { CloseCode, closeQuietly } from "../../shared/net/close.ts";
import { Latest } from "../../shared/net/latest.ts";
import { restartIfOutdated } from "../../shared/net/version.ts";
import { TopicSchema, type ChannelView } from "../../wire/events.ts";
import { BATCH_HEADER, FrameType, WIRE_HEADER, WIRE_VERSION, type ChannelFrame, type LinkFrame } from "../../wire/frames.ts";
import { OpKind } from "../../wire/ops.ts";
import { Fanout } from "./delivery/fanout.ts";
import { Outbox } from "./delivery/outbox.ts";
import { publishListing } from "./delivery/publish.ts";
import { planSweep } from "./delivery/sweep.ts";
import { applyOrFail, failedReply, readLinkFrame } from "./ops/failed.ts";
import { applyOp } from "./ops/index.ts";
import type { OpContext } from "./ops/types.ts";
import { SqlStore } from "./store/sql-store.ts";
import { jsonSetting, Setting } from "./store/store.ts";


export interface ChannelDebug {
  readonly view: ChannelView;
  readonly settings: readonly (readonly [string, string | null])[];
  readonly links: readonly string[];
}

// The single writer for one channel. Relays link in over hibernatable WebSockets tagged with the relay name.
export class Channel extends DurableObject<Env> {
  readonly #store: SqlStore;
  readonly #fanout: Fanout;
  readonly #outbox: Outbox;
  // One update at a time, each sending the state as it is then: concurrent RPCs can land out of order, and a JOIN's
  // update arriving after the QUIT's remove left emptied channels in LIST.
  readonly #publisher = new Latest(() => publishListing(this.env.DIRECTORY.getByName("directory"), this.#store, this.#folded));
  readonly #alarms = new DurabilityAlarms({ context: this.ctx, handlers: { sweep: () => this.#sweep() } });

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#store = new SqlStore(ctx.storage);
    this.#outbox = new Outbox({
      relays: () => new Set(ctx.getWebSockets().flatMap((ws) => ctx.getTags(ws).slice(0, 1))),
      send: (relay, frames) => {
        for (const ws of ctx.getWebSockets(relay)) {
          // Relays on code from before batches take one frame at a time.
          if (!ctx.getTags(ws).includes(BATCH_HEADER)) frames.forEach((frame) => ws.send(frame));
          else ws.send(frames.length === 1 ? defined(frames[0], "one frame") : `{"t":"${FrameType.Batch}","frames":[${frames.join(",")}]}`);
        }
      },
      defer: setTimeout.bind(globalThis),
    });
    this.#fanout = new Fanout({ send: this.#outbox.push.bind(this.#outbox), view: this.view.bind(this) }, this.#store);
  }

  get #folded(): string {
    return this.ctx.id.name ?? "";
  }

  #context(): OpContext {
    return { store: this.#store, now: Date.now(), folded: this.#folded, id: crypto.randomUUID() };
  }

  override fetch(request: Request): Response {
    const relay = request.headers.get("X-Relay") ?? "";

    if (request.headers.get("Upgrade") !== "websocket" || relay === "") return new Response("expected a relay link", { status: 426 });

    restartIfOutdated(this.ctx, request.headers.get(WIRE_HEADER), `channel:${this.#folded}`);

    const { 0: client, 1: server } = new WebSocketPair();

    // Queued frames predate the snapshot below; the new link must not get them after it.
    this.#outbox.flush(Date.now());
    this.ctx.acceptWebSocket(server, request.headers.get(BATCH_HEADER) === "1" ? [relay, BATCH_HEADER] : [relay]);
    server.send(JSON.stringify({ t: FrameType.Snapshot, view: this.#fanout.snapshot(relay) } satisfies ChannelFrame));
    log("channel_link", { channel: this.#folded, relay });

    // The relay compares it too: a relay on an older wire version restarts onto the new code.
    return new Response(null, { status: 101, webSocket: client, headers: { [WIRE_HEADER]: String(WIRE_VERSION) } });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const read = readLinkFrame(data, this.#folded);

    if (!read.ok) return read.answer === null ? undefined : ws.send(JSON.stringify(read.answer));

    const { frame } = read;

    try {
      await this.#onOp(defined(this.ctx.getTags(ws)[0], "a relay link without its relay tag"), frame);
    } catch (error) {
      // A broken invariant outside the op itself still answers the relay, which would otherwise wait out its timeout.
      log("link_frame_failed", { channel: this.#folded, sid: frame.sid, op: frame.op.kind, error: String(error) });
      ws.send(JSON.stringify({ t: FrameType.Reply, id: frame.id, reply: failedReply(frame.op) } satisfies ChannelFrame));
    }
  }

  async #onOp(relay: string, frame: LinkFrame): Promise<void> {
    const before = this.#listed();
    const subject = this.#store.member(frame.sid);
    const modes = this.#store.setting(Setting.Modes) ?? "";
    const { items, reply } = applyOrFail(this.#context(), { sid: frame.sid, relay, op: frame.op });

    this.#fanout.publish(items, subject, modes);

    this.#outbox.push(new Set([relay]), JSON.stringify({ t: FrameType.Reply, id: frame.id, reply } satisfies ChannelFrame));
    this.#outbox.settle(Date.now());

    // Awaited after the reply, so the object can't hibernate with the update unsent.
    if (before !== this.#listed()) await this.#publisher.request();
  }

  override webSocketClose(ws: WebSocket, code: number): void {
    closeQuietly(ws, code);
    log("channel_unlink", { channel: this.#folded, relay: this.ctx.getTags(ws)[0] ?? "" });
    void this.#alarms.sweep(Date.now());
  }

  override webSocketError(ws: WebSocket, error: Error): void {
    log("channel_link_error", { channel: this.#folded, error: String(error) });
    this.webSocketClose(ws, CloseCode.InternalError);
  }

  override async alarm(info?: AlarmInvocationInfo): Promise<void> {
    log("channel_alarm", { channel: this.#folded, retry: info?.isRetry ?? false });
    await this.#alarms.alarm(info);
  }

  view(): ChannelView {
    const topic = jsonSetting(this.#store, Setting.Topic, TopicSchema);
    const modes = this.#store.setting(Setting.Modes) ?? "";

    return { name: this.#store.setting(Setting.Name) ?? this.#folded, seq: this.#store.seq(), topic, members: this.#store.members(), modes };
  }

  // Debug: restart this object, dropping every relay link, to exercise reattach.
  restart(): void {
    log("channel_restart", { channel: this.#folded });
    this.ctx.abort("debug restart");
  }

  debug(): ChannelDebug {
    const settings = [Setting.Name, Setting.Modes, Setting.Key, Setting.Topic, Setting.Created].map((key) => [key, this.#store.setting(key)] as const);
    const links = this.ctx.getWebSockets().flatMap((ws) => this.ctx.getTags(ws).slice(0, 1));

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
      const subject = this.#store.member(sid);
      const modes = this.#store.setting(Setting.Modes) ?? "";
      const { items } = applyOp(this.#context(), { sid, relay: "", op: { kind: OpKind.Quit, id: `quit:${sid}`, reason: "Connection lost" } });

      this.#fanout.publish(items, subject, modes);
    }

    this.#outbox.settle(Date.now());
    log("channel_sweep", { channel: this.#folded, detached: plan.detach.length, expired: plan.expire.length });

    if (plan.expire.length > 0) await this.#publisher.request();

    if (plan.next !== null) await this.#alarms.sweep(plan.next);
  }

  // What LIST shows of this channel; a change republishes it to Directory.
  #listed(): string {
    return JSON.stringify([this.#store.count(), this.#store.setting(Setting.Topic), this.#store.setting(Setting.Modes)]);
  }
}
