import { fold } from "@nosplit/protocol";
import { DurableObject } from "cloudflare:workers";

import { closeQuietly } from "../../shared/close.ts";
import { log } from "../../shared/log.ts";
import { restartIfOutdated, VERSION_HEADER, versionTag } from "../../shared/version.ts";
import type { NetworkEvent } from "../../wire/events.ts";
import { BATCH_HEADER, type Counts, type ListEntry, type RelayFrame, type RequestKind, type SessionFrame } from "../../wire/frames.ts";
import type { SessionProfile } from "../../wire/queries.ts";
import type { Channel } from "../channel/channel.ts";
import type { Directory } from "../directory/directory.ts";
import type { Nick } from "../nick/nick.ts";
import { Cached } from "./cached.ts";
import { relayDebug, type RelayDebug } from "./debug.ts";
import { HANDLERS, quitSession, type Attachment, type Handler, type RelayCore } from "./handlers.ts";
import { ChannelLinks } from "./links.ts";
import { LoadReports } from "./load.ts";
import { profileOf } from "./queries.ts";
import { Routes, stillHolds } from "./routes.ts";

// Requests slower than this are logged with their kind, to find round trips worth cutting.
const SLOW_REQUEST_MS = 500;
const COUNTS_TTL_MS = 30_000;
const LIST_CACHE_FROM = 100;
const LIST_TTL_MS = 10_000;
const decoder = new TextDecoder();

// A session's proxy to the network: sessions dial in (hibernatable), channels are dialled out.
export class Relay extends DurableObject<Env> implements RelayCore {
  readonly routes = new Routes();
  readonly links = new ChannelLinks({
    name: this.name,
    open: async (folded) => {
      const response = await this.env.CHANNEL.getByName(folded).fetch("https://channel/link", {
        headers: { Upgrade: "websocket", "X-Relay": this.name, [VERSION_HEADER]: versionTag(this.env.VERSION), [BATCH_HEADER]: "1" },
      });

      if (response.webSocket === null) throw new Error(`channel ${folded} refused the link: ${response.status}`);

      return response.webSocket;
    },
    deliver: this.deliver.bind(this),
    has: this.has.bind(this),
  });

  readonly #load = new LoadReports(this.ctx, this.env, this.name);
  readonly report = this.#load.report.bind(this.#load);
  readonly #counts = new Cached<Counts>(() => COUNTS_TTL_MS);
  // A small LIST is cheap and tests expect it exact; a big one is the expensive Directory read, and 10 s stale is invisible.
  readonly #list = new Cached<readonly ListEntry[]>((entries) => (entries.length >= LIST_CACHE_FROM ? LIST_TTL_MS : 0));

  get name(): string {
    return this.ctx.id.name ?? "relay:unnamed";
  }

  override fetch(request: Request): Response {
    const sid = new URL(request.url).searchParams.get("sid") ?? "";

    if (request.headers.get("Upgrade") !== "websocket" || sid === "") return new Response("expected a session", { status: 426 });

    restartIfOutdated(this.ctx, this.env.VERSION, request.headers.get(VERSION_HEADER), this.name);

    const { 0: client, 1: server } = new WebSocketPair();

    this.ctx.acceptWebSocket(server, [sid]);
    server.serializeAttachment({ sid, nick: null } satisfies Attachment);
    this.report();

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const frame: SessionFrame = JSON.parse(data instanceof ArrayBuffer ? decoder.decode(data) : data);
    const attachment: Attachment = ws.deserializeAttachment();
    // SAFETY: HANDLERS maps every kind to the handler for exactly that kind's body.
    const handler = HANDLERS[frame.kind] as Handler<RequestKind>;

    try {
      const started = Date.now();
      const body = await handler(this, attachment.sid, frame.body);
      const ms = Date.now() - started;

      if (ms >= SLOW_REQUEST_MS) log("request_slow", { sid: attachment.sid, relay: this.name, kind: frame.kind, ms });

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

  get bindings(): Env {
    return this.env;
  }

  get directory(): DurableObjectStub<Directory> {
    return this.env.DIRECTORY.getByName("directory");
  }

  counts(): Promise<Counts> {
    return this.#counts.get(async () => {
      const [users, channels] = await Promise.all([this.env.POOL.getByName("pool").users(), this.directory.count()]);

      return { users, channels };
    }, Date.now());
  }

  list(): Promise<readonly ListEntry[]> {
    return this.#list.get(() => this.directory.list(), Date.now());
  }

  override alarm(): void {
    this.#load.report(true);
    this.links.sweep();

    if (this.links.size > 0) this.ctx.waitUntil(this.ctx.storage.setAlarm(Date.now() + 10_000));
  }

  // RPC from Nick objects: a MONITOR notice for local watchers. Returns the sids no longer here.
  notify(sids: readonly string[], event: NetworkEvent): readonly string[] {
    return sids.filter((sid) => !this.deliverTo(sid, event));
  }

  // RPC from other relays: a DM (or KILL) for one of our sessions. False when it isn't here or no longer holds `nick`.
  deliverTo(sid: string, event: NetworkEvent, nick?: string): boolean {
    if (!stillHolds(this.attachment(sid)?.nick, nick)) return false;

    this.deliver([sid], { t: "event", channel: null, seq: 0, event });

    return true;
  }

  // RPC from other relays: WALLOPS for every local session; sessions without +w drop it.
  broadcast(event: NetworkEvent): void {
    const data = JSON.stringify({ t: "event", channel: null, seq: 0, event } satisfies RelayFrame);

    for (const ws of this.ctx.getWebSockets()) ws.send(data);
  }

  has(sid: string): boolean {
    return this.ctx.getWebSockets(sid).length > 0;
  }

  // RPC from other relays: WHOIS details for one of our sessions.
  profile(sid: string): SessionProfile | null {
    return profileOf(this, sid);
  }

  // Debug: restart this object, dropping every socket, to exercise reattach.
  restart(): void {
    log("relay_restart", { relay: this.name });
    this.ctx.abort("debug restart");
  }

  debug(): Promise<RelayDebug> {
    return relayDebug({ name: this.name, sockets: this.ctx.getWebSockets(), links: this.links, version: this.env.VERSION });
  }
}
