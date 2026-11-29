import { fold } from "@nosplit/protocol";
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

const OBJECTS = "objects: relay, channel, nick, pool, directory";

// The path is untrusted: names can hold "/"; anything but a known object is a 404.
const READ = new URLPattern({ pathname: "/api/debug/:object{/:name(.*)}?" });
const RESTART = new URLPattern({ pathname: "/api/debug/:object/:name(.+)/restart" });

// URLPattern hands names back still percent-encoded (%2F is a "/" in the name); a malformed escape fails the parse.
const NameSchema = v.pipe(
  v.string(),
  v.rawTransform(({ dataset, addIssue, NEVER }) => {
    try {
      return decodeURIComponent(dataset.value);
    } catch {
      addIssue({ message: "malformed percent escape" });

      return NEVER;
    }
  }),
);

const ReadSchema = v.object({ object: v.enum(DebugObject), name: v.optional(NameSchema, "") });
const RestartSchema = v.object({ object: v.picklist([DebugObject.Relay, DebugObject.Channel]), name: NameSchema });

// Absent from requests over a service binding.
const CfSchema = v.object({ colo: v.string() });

const text = (body: string, status: number) => new Response(body, { status });

async function debug(request: Request, env: Env, pathname: string): Promise<Response> {
  const given = /^Bearer +(\S+) *$/.exec(request.headers.get("Authorization") ?? "")?.[1] ?? null;

  if (!sameToken(given, env.DEBUG_TOKEN)) return text("unauthorized", 401);

  const restart = request.method === "POST" ? v.safeParse(RestartSchema, RESTART.exec({ pathname })?.pathname.groups) : null;
  const read = request.method === "GET" ? v.safeParse(ReadSchema, READ.exec({ pathname })?.pathname.groups) : null;

  if (restart?.success) {
    const { object, name } = restart.output;
    const stub = object === DebugObject.Relay ? env.RELAY.getByName(name) : env.CHANNEL.getByName(fold(name));

    const error = await stub.restart().then(
      () => null,
      (reason: Error) => reason.message,
    );

    return Response.json({ restarted: name, error });
  }

  if (!read?.success) return text(OBJECTS, 404);
  const { object, name } = read.output;

  return match(object)
    .with(DebugObject.Relay, async () => Response.json(await env.RELAY.getByName(name).debug()))
    .with(DebugObject.Channel, async () => Response.json(await env.CHANNEL.getByName(fold(name)).debug()))
    .with(DebugObject.Nick, async () => Response.json(await env.NICK.getByName(fold(name)).owner()))
    .with(DebugObject.Pool, async () => Response.json(await env.POOL.getByName("pool").stats()))
    .with(DebugObject.Directory, async () => Response.json(await env.DIRECTORY.getByName("directory").list()))
    .exhaustive();
}

function upgrade(request: Request, env: Env, ctx: ExecutionContext): Response {
  if (request.headers.get("Upgrade") !== "websocket") return text("IRC over WebSocket: connect with wss", 426);

  const protocol = pickSubprotocol(request.headers.get("Sec-WebSocket-Protocol"));
  const { 0: client, 1: server } = new WebSocketPair();
  const peer = { ip: request.headers.get("CF-Connecting-IP") ?? "", port: 0 };
  const transport = new WsTransport(server, peer, protocol, new URL(request.url).protocol === "https:");
  const headers = new Headers();
  const colo = v.is(CfSchema, request.cf) ? request.cf.colo : null;
  // Load tests over a service binding have no request.cf; with the token they say which region they stand in for.
  const override = sameToken(request.headers.get("X-Loadtest-Token"), env.LOADTEST_TOKEN) ? parseRegion(request.headers.get("X-Loadtest-Region")) : null;

  if (protocol !== null) headers.set("Sec-WebSocket-Protocol", protocol);
  ctx.waitUntil(serve(transport, env, colo, override ?? regionOf(colo)));

  return new Response(null, { status: 101, webSocket: client, headers });
}

// Every HTTP route. GET /api/stats; GET /api/debug/<object>/<name> and POST .../restart (relay, channel) behind
// DEBUG_TOKEN; /irc upgrades to IRC over WebSocket; other /api/ paths are 404; anything else is a static asset.
export async function http(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { pathname } = new URL(request.url);

  if (pathname === "/irc") return upgrade(request, env, ctx);

  if (pathname === "/api/stats" && request.method === "GET") return Response.json(await env.POOL.getByName("pool").stats());

  if (pathname === "/api/debug" || pathname.startsWith("/api/debug/")) return debug(request, env, pathname);

  return pathname.startsWith("/api/") ? text("not found", 404) : env.ASSETS.fetch(request);
}
