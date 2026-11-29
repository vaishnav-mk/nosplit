import { sValidator } from "@hono/standard-validator";
import { fold } from "@nosplit/protocol";
import type { Context } from "hono";
import { Hono } from "hono/tiny";
import { bearerAuth } from "hono/bearer-auth";
import { match } from "ts-pattern";
import * as v from "valibot";

import { serve } from "./serve.ts";
import { parseRegion, regionOf } from "./shared/topology/regions.ts";
import { pickSubprotocol, WsTransport } from "./transport/ws.ts";

const encoder = new TextEncoder();

// Constant-time; an unset or empty secret matches nothing.
export function sameToken(given: string | null, token: string | undefined): boolean {
  const offered = encoder.encode(given ?? "");
  const expected = encoder.encode(token ?? "");

  return expected.length > 0 && offered.length === expected.length && crypto.subtle.timingSafeEqual(offered, expected);
}

// Objects /api/debug/<object>/<name> can read.
export const DebugObject = { Relay: "relay", Channel: "channel", Nick: "nick", Pool: "pool", Directory: "directory" } as const;

export type DebugObject = (typeof DebugObject)[keyof typeof DebugObject];

type App = { Bindings: Env };

const OBJECTS = "objects: relay, channel, nick, pool, directory";
const DebugParamsSchema = v.object({ object: v.enum(DebugObject) });
const RestartParamsSchema = v.object({ object: v.picklist([DebugObject.Relay, DebugObject.Channel]) });

// Absent from requests over a service binding.
const CfSchema = v.object({ colo: v.string() });

// The path is untrusted: anything but a known object gets the 404.
const knownObject = (result: { readonly success: boolean }, c: Context<App>) => (result.success ? undefined : c.text(OBJECTS, 404));

// A bad or missing token, or no Authorization header at all, is a 401 whatever its form.
const UNAUTHORIZED = { message: (c: Context<App>) => c.text("unauthorized", 401) };

// Every HTTP route. GET /api/stats; GET /api/debug/<object>/<name> and POST .../restart (relay, channel) behind
// DEBUG_TOKEN; /irc upgrades to IRC over WebSocket; anything else is a static asset.
export const app = new Hono<App>()
  .get("/api/stats", async (c) => c.json(await c.env.POOL.getByName("pool").stats()))
  .use("/api/debug/*", (c, next) =>
    bearerAuth<App>({ token: c.env.DEBUG_TOKEN, noAuthenticationHeader: UNAUTHORIZED, invalidAuthenticationHeader: UNAUTHORIZED, invalidToken: UNAUTHORIZED })(c, next),
  )
  // Names can hold "/"; channels are named by their folded name.
  .post("/api/debug/:object/:name{.+}/restart", sValidator("param", RestartParamsSchema, knownObject), async (c) => {
    const name = c.req.param("name") ?? "";
    const stub = c.req.valid("param").object === DebugObject.Relay ? c.env.RELAY.getByName(name) : c.env.CHANNEL.getByName(fold(name));

    const error = await stub.restart().then(
      () => null,
      (reason: Error) => reason.message,
    );

    return c.json({ restarted: name, error });
  })
  .get("/api/debug/:object/:name{.*}?", sValidator("param", DebugParamsSchema, knownObject), async (c) => {
    const name = c.req.param("name") ?? "";
    const { env } = c;

    return match(c.req.valid("param").object)
      .with(DebugObject.Relay, async () => c.json(await env.RELAY.getByName(name).debug()))
      .with(DebugObject.Channel, async () => c.json(await env.CHANNEL.getByName(fold(name)).debug()))
      .with(DebugObject.Nick, async () => c.json(await env.NICK.getByName(fold(name)).owner()))
      .with(DebugObject.Pool, async () => c.json(await env.POOL.getByName("pool").stats()))
      .with(DebugObject.Directory, async () => c.json(await env.DIRECTORY.getByName("directory").list()))
      .exhaustive();
  })
  .all("/api/debug/*", (c) => c.text(OBJECTS, 404))
  .all("/api/:rest{.*}", (c) => c.text("not found", 404))
  .all("/irc", (c) => {
    if (c.req.header("Upgrade") !== "websocket") return c.text("IRC over WebSocket: connect with wss", 426);

    const protocol = pickSubprotocol(c.req.header("Sec-WebSocket-Protocol") ?? null);
    const { 0: client, 1: server } = new WebSocketPair();
    const peer = { ip: c.req.header("CF-Connecting-IP") ?? "", port: 0 };
    const transport = new WsTransport(server, peer, protocol, new URL(c.req.url).protocol === "https:");
    const headers = new Headers();
    const { cf } = c.req.raw;
    const colo = v.is(CfSchema, cf) ? cf.colo : null;
    // Load tests over a service binding have no request.cf; with the token they say which region they stand in for.
    const override = sameToken(c.req.raw.headers.get("X-Loadtest-Token"), c.env.LOADTEST_TOKEN) ? parseRegion(c.req.raw.headers.get("X-Loadtest-Region")) : null;

    if (protocol !== null) headers.set("Sec-WebSocket-Protocol", protocol);

    c.executionCtx.waitUntil(serve(transport, c.env, colo, override ?? regionOf(colo)));

    return new Response(null, { status: 101, webSocket: client, headers });
  })
  .all("*", (c) => c.env.ASSETS.fetch(c.req.raw));
