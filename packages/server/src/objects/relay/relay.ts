import { fold } from "@nosplit/protocol";
import { DurableObject } from "cloudflare:workers";

import { log } from "../../shared/log.ts";
import { CloseCode, closeQuietly } from "../../shared/net/close.ts";
import { restartIfOutdated } from "../../shared/net/version.ts";
import type { NetworkEvent } from "../../wire/events.ts";
import { BATCH_HEADER, FrameType, WIRE_HEADER, WIRE_VERSION, type RelayFrame } from "../../wire/frames.ts";
import type { SessionProfile } from "../../wire/queries.ts";
import type { Channel } from "../channel/channel.ts";
import type { Directory } from "../directory/directory.ts";
import type { Nick } from "../nick/nick.ts";
import { ChannelLinks } from "./channels/links.ts";
import { relayDebug, type RelayDebug } from "./debug.ts";
import { answer } from "./handlers/answer.ts";
import { quitSession, type Attachment, type RelayCore } from "./handlers/handlers.ts";
import { profileOf } from "./handlers/queries.ts";
import { NetworkReads } from "./sessions/cached.ts";
import { LoadReports } from "./sessions/load.ts";
import { attachmentOf } from "./sessions/attachment.ts";
import { Routes, stillHolds } from "./sessions/routes.ts";


// A session's proxy to the network: sessions dial in (hibernatable), channels are dialled out.
export class Relay extends DurableObject<Env> implements RelayCore {
  readonly routes = new Routes();
  readonly links = new ChannelLinks({
    name: this.name,
    open: async (folded) => {
      const response = await this.env.CHANNEL.getByName(folded).fetch("https://channel/link", {
        headers: { Upgrade: "websocket", "X-Relay": this.name, [WIRE_HEADER]: String(WIRE_VERSION), [BATCH_HEADER]: "1" },
      });

      if (response.webSocket === null) throw new Error(`channel ${folded} refused the link: ${response.status}`);

      // A channel that woke on newer wire code than ours: restart, and our sessions reattach on the new code too.
      restartIfOutdated(this.ctx, response.headers.get(WIRE_HEADER), this.name);

      return response.webSocket;
    },
    deliver: this.deliver.bind(this),
    has: this.has.bind(this),
  });

  readonly #started = Date.now();
  readonly #load = new LoadReports(this.ctx, this.env, this.name);
  readonly report = this.#load.report.bind(this.#load);
  readonly #reads = new NetworkReads(this.env);
  readonly counts = this.#reads.counts.bind(this.#reads);
  readonly list = this.#reads.list.bind(this.#reads);

  get name(): string {
    return this.ctx.id.name ?? "relay:unnamed";
  }

  override fetch(request: Request): Response {
    const sid = new URL(request.url).searchParams.get("sid") ?? "";

    if (request.headers.get("Upgrade") !== "websocket" || sid === "") return new Response("expected a session", { status: 426 });

    restartIfOutdated(this.ctx, request.headers.get(WIRE_HEADER), this.name);

    const { 0: client, 1: server } = new WebSocketPair();

    this.ctx.acceptWebSocket(server, [sid]);
    server.serializeAttachment({ sid, nick: null } satisfies Attachment);
    this.report();

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const reply = await answer(this, this.ctx.getTags(ws)[0] ?? "", data);

    if (reply !== null) ws.send(JSON.stringify(reply));
  }

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    const attachment = this.#attachmentOf(ws);

    closeQuietly(ws, code);

    this.report();
    await quitSession(this, attachment, "Connection closed");
  }

  override async webSocketError(ws: WebSocket, error: Error): Promise<void> {
    log("session_socket_error", { relay: this.name, error: String(error) });
    await this.webSocketClose(ws, CloseCode.InternalError);
  }

  attachment(sid: string): Attachment | null {
    const ws = this.ctx.getWebSockets(sid)[0];

    return ws === undefined ? null : attachmentOf(sid, ws);
  }

  #attachmentOf(ws: WebSocket): Attachment {
    return attachmentOf(this.ctx.getTags(ws)[0] ?? "", ws);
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

    this.deliver([sid], { t: FrameType.Event, channel: null, seq: 0, event });

    return true;
  }

  // RPC from other relays: WALLOPS for every local session; sessions without +w drop it.
  broadcast(event: NetworkEvent): void {
    const data = JSON.stringify({ t: FrameType.Event, channel: null, seq: 0, event } satisfies RelayFrame);

    for (const ws of this.ctx.getWebSockets()) ws.send(data);
  }

  has(sid: string): boolean {
    return this.ctx.getWebSockets(sid).length > 0;
  }

  // RPC from Directory's ghost sweep: the sids no longer connected here.
  absent(sids: readonly string[]): readonly string[] {
    return sids.filter((sid) => !this.has(sid));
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
    return relayDebug({ name: this.name, sessions: this.ctx.getWebSockets().map((ws) => this.#attachmentOf(ws)), links: this.links, version: this.env.VERSION, started: this.#started });
  }
}
