import { connector, relayFor } from "./network.ts";
import type { ServerInfo } from "./session/core/context.ts";
import { Session } from "./session/core/session.ts";
import { cloak } from "./shared/irc/cloak.ts";
import { log } from "./shared/log.ts";
import type { Region } from "./shared/topology/regions.ts";
import type { Transport } from "./transport/types.ts";

export const VERSION = "nosplit-0.1";
const CREATED = "Sun Nov 29 2026";

// Both entry points end here: from this line on nothing knows whether the client came over TCP or wss.
export async function serve(transport: Transport, env: Env, colo: string | null, region: Region): Promise<void> {
  const sid = crypto.randomUUID();
  const [relay, host] = await Promise.all([relayFor(env, region, sid), cloak(transport.peer.ip, env.CLOAK_KEY, "nosplit")]);
  const server: ServerInfo = { name: env.SERVER_NAME, network: env.NETWORK, version: VERSION, created: CREATED };

  log("connect", { sid, relay, kind: transport.kind, secure: transport.secure, colo, region });
  await new Session(transport, { sid, host, server, connect: connector(env, relay, region, sid) }).run();
  log("disconnect", { sid, relay, reason: transport.closeReason });
}
