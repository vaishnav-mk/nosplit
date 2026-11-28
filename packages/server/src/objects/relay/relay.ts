import { fold } from "@nosplit/protocol";
import { DurableObject } from "cloudflare:workers";

import { closeQuietly } from "../../shared/close.ts";
import { log } from "../../shared/log.ts";
import type { ChannelView, ChatEvent } from "../../wire/events.ts";
import type { Counts, RelayFrame, RequestKind, SessionFrame } from "../../wire/frames.ts";
import type { Channel } from "../channel/channel.ts";
import type { Directory } from "../directory/directory.ts";
import type { Nick } from "../nick/nick.ts";
import { HANDLERS, quitSession, type Attachment, type Handler, type RelayCore } from "./handlers.ts";
import { ChannelLinks } from "./links.ts";
import { Routes } from "./routes.ts";

const REPORT_EVERY_MS = 30_000;
const COUNTS_TTL_MS = 30_000;
const decoder = new TextDecoder();

export interface RelayDebug {
  readonly name: string;
  readonly sessions: readonly Attachment[];
  readonly channels: readonly ChannelView[];
}

// A session's proxy to the network: sessions dial in (hibernatable), channels are dialled out.
export class Relay extends DurableObject<Env> implements RelayCore {
  readonly routes = new Routes();
  readonly links = new ChannelLinks({
    name: this.name,
    open: async (folded) => {
      const response = await this.env.CHANNEL.getByName(folded).fetch("https://channel/link", {
        headers: { Upgrade: "websocket", "X-Relay": this.name },
      });

      if (response.webSocket === null) throw new Error(`channel ${folded} refused the link: ${response.status}`);

      return response.webSocket;
    },
    deliver: this.deliver.bind(this),
  });

  #reportedAt = 0;
  #counts: { readonly value: Counts; readonly at: number } | null = null;

  get name(): string {
    return this.ctx.id.name ?? "relay:unnamed";
  }

  override fetch(request: Request): Response {
    const sid = new URL(request.url).searchParams.get("sid") ?? "";

    if (request.headers.get("Upgrade") !== "websocket" || sid === "") return new Response("expected a session", { status: 426 });

    const { 0: client, 1: server } = new WebSocketPair();

    this.ctx.acceptWebSocket(server, [sid]);
    server.serializeAttachment({ sid, nick: null } satisfies Attachment);

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const frame: SessionFrame = JSON.parse(data instanceof ArrayBuffer ? decoder.decode(data) : data);
    const attachment: Attachment = ws.deserializeAttachment();
    // SAFETY: HANDLERS maps every kind to the handler for exactly that kind's body.
    const handler = HANDLERS[frame.kind] as Handler<RequestKind>;

    try {
      const body = await handler(this, attachment.sid, frame.body);

      ws.send(JSON.stringify({ t: "reply", id: frame.id, body } satisfies RelayFrame));
    } catch (error) {
      log("request_failed", { sid: attachment.sid, relay: this.name, kind: frame.kind, error: String(error) });
      ws.send(JSON.stringify({ t: "fail", id: frame.id, error: String(error) } satisfies RelayFrame));
    }
  }

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    const attachment: Attachment = ws.deserializeAttachment();

    closeQuietly(ws, code);

    this.report();
    await quitSession(this, attachment, "Connection closed");
  }

  override async webSocketError(ws: WebSocket, error: Error): Promise<void> {
    log("session_socket_error", { relay: this.name, error: String(error) });
    await this.webSocketClose(ws, 1011);
  }

  attachment(sid: string): Attachment | null {
    const ws = this.ctx.getWebSockets(sid)[0];

    return ws === undefined ? null : ws.deserializeAttachment();
  }

  save(attachment: Attachment): void {
    for (const ws of this.ctx.getWebSockets(attachment.sid)) ws.serializeAttachment(attachment);
  }

  deliver(sids: Iterable<string>, frame: RelayFrame): void {
    const data = JSON.stringify(frame);

    for (const sid of sids) for (const ws of this.ctx.getWebSockets(sid)) ws.send(data);
  }

  nick(name: string): DurableObjectStub<Nick> {
    return this.env.NICK.getByName(fold(name));
  }

  get relays(): DurableObjectNamespace<Relay> {
    return this.env.RELAY;
  }

  channel(name: string): DurableObjectStub<Channel> {
    return this.env.CHANNEL.getByName(fold(name));
  }

  get directory(): DurableObjectStub<Directory> {
    return this.env.DIRECTORY.getByName("directory");
  }

  async counts(): Promise<Counts> {
    if (this.#counts !== null && Date.now() - this.#counts.at < COUNTS_TTL_MS) return this.#counts.value;

    const [users, channels] = await Promise.all([this.env.POOL.getByName("pool").users(), this.directory.count()]);

    this.#counts = { value: { users, channels }, at: Date.now() };

    return this.#counts.value;
  }

  // Load reports feed Pool scaling and LUSERS. An alarm repeats them while anyone is connected.
  report(): void {
    if (Date.now() - this.#reportedAt < REPORT_EVERY_MS) return;

    this.#reportedAt = Date.now();

    const sessions = this.ctx.getWebSockets().length;

    const reported = this.env.POOL.getByName("pool")
      .report(this.name, sessions)
      .catch((error) => log("report_failed", { relay: this.name, error: String(error) }));

    const scheduled = sessions > 0 ? this.ctx.storage.setAlarm(Date.now() + REPORT_EVERY_MS) : Promise.resolve();

    this.ctx.waitUntil(Promise.all([reported, scheduled]));
  }

  override alarm(): void {
    this.#reportedAt = 0;
    this.report();
  }

  // RPC from other relays: a DM for one of our sessions. False when the session isn't here.
  deliverTo(sid: string, event: ChatEvent): boolean {
    if (this.ctx.getWebSockets(sid).length === 0) return false;

    this.deliver([sid], { t: "event", channel: null, seq: 0, event });

    return true;
  }

  has(sid: string): boolean {
    return this.ctx.getWebSockets(sid).length > 0;
  }

  // Debug: restart this object, dropping every socket, to exercise reattach.
  restart(): void {
    log("relay_restart", { relay: this.name });
    this.ctx.abort("debug restart");
  }

  debug(): RelayDebug {
    const sessions: Attachment[] = this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment());
    const channels = sessions.flatMap((session) => this.links.channelsOf(session.sid));
    const views = [...new Set(channels)].flatMap((name) => this.links.replica(name)?.view() ?? []);

    return { name: this.name, sessions, channels: views };
  }
}
