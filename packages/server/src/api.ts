import { fold } from "@nosplit/protocol";
import { match } from "ts-pattern";

const encoder = new TextEncoder();

// Constant-time; an unset or empty secret matches nothing.
export function sameToken(given: string | null, token: string | undefined): boolean {
  const offered = encoder.encode(given ?? "");
  const expected = encoder.encode(token ?? "");

  return expected.length > 0 && offered.length === expected.length && crypto.subtle.timingSafeEqual(offered, expected);
}

export const ApiRoute = { Stats: "stats", Debug: "debug" } as const;

export type ApiRoute = (typeof ApiRoute)[keyof typeof ApiRoute];

// Objects /api/debug/<object>/<name> can read.
export const DebugObject = { Relay: "relay", Channel: "channel", Nick: "nick", Pool: "pool", Directory: "directory" } as const;

export type DebugObject = (typeof DebugObject)[keyof typeof DebugObject];

// GET /api/stats; GET /api/debug/<object>/<name> and POST .../restart (relay, channel) behind DEBUG_TOKEN.
export async function api(request: Request, env: Env): Promise<Response> {
  const [, , route = "", object = "", ...rest] = new URL(request.url).pathname.split("/");
  const restart = request.method === "POST" && rest.at(-1) === "restart";
  const name = decodeURIComponent((restart ? rest.slice(0, -1) : rest).join("/"));

  if (route === ApiRoute.Stats) return Response.json(await env.POOL.getByName("pool").stats());

  if (route !== ApiRoute.Debug) return new Response("not found", { status: 404 });

  if (!sameToken(request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? null, env.DEBUG_TOKEN)) return new Response("unauthorized", { status: 401 });

  // The path is untrusted: anything but a known object falls through to the 404.
  const stub = restart
    ? match(object)
        .with(DebugObject.Relay, () => env.RELAY.getByName(name))
        .with(DebugObject.Channel, () => env.CHANNEL.getByName(fold(name)))
        .otherwise(() => null)
    : null;

  if (stub !== null) {
    const error = await stub.restart().then(
      () => null,
      (reason: Error) => reason.message,
    );

    return Response.json({ restarted: name, error });
  }

  return match(object)
    .with(DebugObject.Relay, async () => Response.json(await env.RELAY.getByName(name).debug()))
    .with(DebugObject.Channel, async () => Response.json(await env.CHANNEL.getByName(fold(name)).debug()))
    .with(DebugObject.Nick, async () => Response.json(await env.NICK.getByName(fold(name)).owner()))
    .with(DebugObject.Pool, async () => Response.json(await env.POOL.getByName("pool").stats()))
    .with(DebugObject.Directory, async () => Response.json(await env.DIRECTORY.getByName("directory").list()))
    .otherwise(async () => new Response("objects: relay, channel, nick, pool, directory", { status: 404 }));
}
