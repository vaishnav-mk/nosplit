import { DurabilityTopology, type TopologyClient, type TopologyMember } from "durability/experimental";

import { SocketLink, type Connector } from "./session/uplink/link.ts";
import { VERSION_HEADER, versionTag } from "./shared/net/version.ts";
import type { Region } from "./shared/topology/regions.ts";
import { pickRelay, regionOfGroup, relayGroup, relayMembers, relayName, SEED_RELAYS, topologyKey } from "./shared/topology/topology.ts";

let client: TopologyClient | null = null;

// The last members this isolate saw per region: sessions pick from it while the cache refreshes behind them.
const known = new Map<Region, readonly TopologyMember[]>();

function topology(env: Env): TopologyClient {
  client ??= DurabilityTopology.client({
    // KV's edge cache defaults to 60 s; 30 s is its minimum, so new relays reach sessions sooner.
    read: (group) => env.TOPOLOGY.get(topologyKey(env.KV_PREFIX, group), { cacheTtl: 30 }),
    // Sessions never wait on a refresh (see relayFor), so refreshing often costs nothing.
    ttlMs: 10_000,
    seed: (group) => {
      const region = regionOfGroup(group);

      return region === null ? undefined : relayMembers(region, SEED_RELAYS);
    },
    staleIfErrorMs: 300_000,
  });

  return client;
}

export async function relayFor(env: Env, region: Region, sid: string): Promise<string> {
  const refresh = topology(env)
    .get(relayGroup(region))
    .then(({ members }) => {
      known.set(region, members);

      return members;
    })
    .catch(() => []);

  const members = known.get(region) ?? (await refresh);

  return pickRelay(members, sid) ?? relayName(region, 0);
}

// The hint only matters when the relay is created: it lands in its region even if its first caller doesn't.
export function connector(env: Env, relay: string, region: Region, sid: string): Connector {
  return async (events) => {
    const started = Date.now();

    const response = await env.RELAY.getByName(relay, { locationHint: region }).fetch(`https://relay/session?sid=${encodeURIComponent(sid)}`, {
      headers: { Upgrade: "websocket", [VERSION_HEADER]: versionTag(env.VERSION) },
    });

    if (response.webSocket === null) throw new Error(`relay ${relay} refused the session: ${response.status}`);

    return new SocketLink(response.webSocket, events, { sid, relay, dial: Date.now() - started });
  };
}
