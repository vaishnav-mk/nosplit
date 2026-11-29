import { fold } from "@nosplit/protocol";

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

// GET /api/stats; GET /api/debug/<object>/<name> and POST .../restart (relay, channel) behind DEBUG_TOKEN.
export async function api(request: Request, env: Env): Promise<Response> {
  const [, , route = "", object = "", ...rest] = new URL(request.url).pathname.split("/");
  const restart = request.method === "POST" && rest.at(-1) === "restart";
  const name = decodeURIComponent((restart ? rest.slice(0, -1) : rest).join("/"));

  if (route === "stats") return Response.json(await env.POOL.getByName("pool").stats());

  if (route !== "debug") return new Response("not found", { status: 404 });

  if (!sameToken(request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? null, env.DEBUG_TOKEN)) return new Response("unauthorized", { status: 401 });

  if (restart && (object === DebugObject.Relay || object === DebugObject.Channel)) {
    const stub = object === DebugObject.Relay ? env.RELAY.getByName(name) : env.CHANNEL.getByName(fold(name));

    const error = await stub.restart().then(
      () => null,
      (reason: Error) => reason.message,
    );

    return Response.json({ restarted: name, error });
  }

  if (object === DebugObject.Relay) return Response.json(await env.RELAY.getByName(name).debug());

  if (object === DebugObject.Channel) return Response.json(await env.CHANNEL.getByName(fold(name)).debug());

  if (object === DebugObject.Nick) return Response.json(await env.NICK.getByName(fold(name)).owner());

  if (object === DebugObject.Pool) return Response.json(await env.POOL.getByName("pool").stats());

  if (object === DebugObject.Directory) return Response.json(await env.DIRECTORY.getByName("directory").list());

  return new Response("objects: relay, channel, nick, pool, directory", { status: 404 });
}
