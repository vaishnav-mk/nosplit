import { api } from "./api.ts";
import { serve } from "./serve.ts";
import { isolateColo } from "./shared/regions.ts";
import { parsePeer, TcpTransport } from "./transport/tcp.ts";
import { pickSubprotocol, WsTransport } from "./transport/ws.ts";

export { Channel } from "./objects/channel/channel.ts";

export { Directory } from "./objects/directory/directory.ts";

export { Nick } from "./objects/nick/nick.ts";

export { Pool } from "./objects/pool/pool.ts";

export { Relay } from "./objects/relay/relay.ts";

export default {
  async connect(socket, env) {
    const [info, colo] = await Promise.all([socket.opened, isolateColo()]);

    await serve(new TcpTransport(socket, parsePeer(info.remoteAddress)), env, colo);
  },

  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);

    if (pathname.startsWith("/api/")) return api(request, env);

    if (pathname !== "/irc") return env.ASSETS.fetch(request);

    if (request.headers.get("Upgrade") !== "websocket") return new Response("IRC over WebSocket: connect with wss", { status: 426 });

    const protocol = pickSubprotocol(request.headers.get("Sec-WebSocket-Protocol"));
    const { 0: client, 1: server } = new WebSocketPair();
    const transport = new WsTransport(server, { ip: request.headers.get("CF-Connecting-IP") ?? "", port: 0 }, protocol);
    const headers = new Headers();

    if (protocol !== null) headers.set("Sec-WebSocket-Protocol", protocol);

    ctx.waitUntil(serve(transport, env, request.cf?.colo ?? null));

    return new Response(null, { status: 101, webSocket: client, headers });
  },
} satisfies ExportedHandler<Env>;
