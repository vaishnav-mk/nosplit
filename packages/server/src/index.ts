import hunter2 from "@nosplit/hunter2/wasm/hunter2.wasm";

import { api, sameToken } from "./api.ts";
import { serve } from "./serve.ts";
import { isolateColo, parseRegion, regionOf } from "./shared/topology/regions.ts";
import { parsePeer, TcpTransport } from "./transport/tcp.ts";
import { sniff, type TlsConfig } from "./transport/tls.ts";
import { pickSubprotocol, WsTransport } from "./transport/ws.ts";

export { Account } from "./objects/account/account.ts";

export { Channel } from "./objects/channel/channel.ts";

export { Directory } from "./objects/directory/directory.ts";

export { Nick } from "./objects/nick/nick.ts";

export { Pool } from "./objects/pool/pool.ts";

export { Relay } from "./objects/relay/relay.ts";

// Optional secrets: wrangler types only lists required ones. Without the TLS pair the TCP port is plain only.
declare global {
  interface Env {
    readonly TLS_CERT_CHAIN?: string;
    readonly TLS_KEY?: string;
    readonly LOADTEST_TOKEN?: string;
  }
}

export default {
  async connect(socket, env) {
    const { TLS_CERT_CHAIN: certificateChain = "", TLS_KEY: privateKey = "" } = env;
    const tls: TlsConfig | null = certificateChain === "" || privateKey === "" ? null : { module: hunter2, certificateChain, privateKey };
    const [info, colo, bytes] = await Promise.all([socket.opened, isolateColo(), sniff(socket, tls)]);

    if (bytes === null) return;

    const transport = new TcpTransport(bytes, parsePeer(info.remoteAddress));

    await serve(transport, env, colo, regionOf(colo));
    // A close started by KILL or ping timeout (TLS close_notify, 2 s flush) must finish before the socket goes.
    await transport.closed;
  },

  fetch(request, env, ctx) {
    const { pathname, protocol: scheme } = new URL(request.url);

    if (pathname.startsWith("/api/")) return api(request, env);

    if (pathname !== "/irc") return env.ASSETS.fetch(request);

    if (request.headers.get("Upgrade") !== "websocket") return new Response("IRC over WebSocket: connect with wss", { status: 426 });

    const protocol = pickSubprotocol(request.headers.get("Sec-WebSocket-Protocol"));
    const { 0: client, 1: server } = new WebSocketPair();
    const peer = { ip: request.headers.get("CF-Connecting-IP") ?? "", port: 0 };
    const transport = new WsTransport(server, peer, protocol, scheme === "https:");
    const headers = new Headers();
    const colo = request.cf?.colo ?? null;
    // Load tests over a service binding have no request.cf; with the token they say which region they stand in for.
    const override = sameToken(request.headers.get("X-Loadtest-Token"), env.LOADTEST_TOKEN) ? parseRegion(request.headers.get("X-Loadtest-Region")) : null;

    if (protocol !== null) headers.set("Sec-WebSocket-Protocol", protocol);

    ctx.waitUntil(serve(transport, env, colo, override ?? regionOf(colo)));

    return new Response(null, { status: 101, webSocket: client, headers });
  },
} satisfies ExportedHandler<Env>;
