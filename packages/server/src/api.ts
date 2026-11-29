import { fold } from "@nosplit/protocol";

const encoder = new TextEncoder();

// Constant-time; an unset or empty secret matches nothing.
export function sameToken(given: string | null, token: string | undefined): boolean {
  const offered = encoder.encode(given ?? "");
  const expected = encoder.encode(token ?? "");

  return expected.length > 0 && offered.length === expected.length && crypto.subtle.timingSafeEqual(offered, expected);
}

// GET /api/stats; GET /api/debug/<object>/<name> and POST .../restart (relay, channel) behind DEBUG_TOKEN.
export async function api(request: Request, env: Env): Promise<Response> {
  const [, , route = "", object = "", ...rest] = new URL(request.url).pathname.split("/");
  const restart = request.method === "POST" && rest.at(-1) === "restart";
  const name = decodeURIComponent((restart ? rest.slice(0, -1) : rest).join("/"));

  if (route === "stats") return Response.json(await env.POOL.getByName("pool").stats());

  if (route !== "debug") return new Response("not found", { status: 404 });

  if (!sameToken(request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? null, env.DEBUG_TOKEN)) return new Response("unauthorized", { status: 401 });

  if (restart && (object === "relay" || object === "channel")) {
    const stub = object === "relay" ? env.RELAY.getByName(name) : env.CHANNEL.getByName(fold(name));

    const error = await stub.restart().then(
      () => null,
      (reason: Error) => reason.message,
    );

    return Response.json({ restarted: name, error });
  }

  if (object === "relay") return Response.json(await env.RELAY.getByName(name).debug());

  if (object === "channel") return Response.json(await env.CHANNEL.getByName(fold(name)).debug());

  if (object === "nick") return Response.json(await env.NICK.getByName(fold(name)).owner());

  if (object === "pool") return Response.json(await env.POOL.getByName("pool").stats());

  if (object === "directory") return Response.json(await env.DIRECTORY.getByName("directory").list());

  return new Response("objects: relay, channel, nick, pool, directory", { status: 404 });
}
