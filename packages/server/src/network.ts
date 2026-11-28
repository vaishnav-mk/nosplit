import { DurabilityTopology, type TopologyClient } from "durability/experimental";

import { SocketLink, type Connector } from "./session/link.ts";
import type { Region } from "./shared/regions.ts";
import { pickRelay, regionOfGroup, relayGroup, relayMembers, relayName, SEED_RELAYS, topologyKey } from "./shared/topology.ts";

let client: TopologyClient | null = null;

function topology(env: Env): TopologyClient {
  client ??= DurabilityTopology.client({
    read: (group) => env.TOPOLOGY.get(topologyKey(env.KV_PREFIX, group)),
    seed: (group) => {
      const region = regionOfGroup(group);

      return region === null ? undefined : relayMembers(region, SEED_RELAYS);
    },
    staleIfErrorMs: 300_000,
  });

  return client;
}

export async function relayFor(env: Env, region: Region, sid: string): Promise<string> {
  const { members } = await topology(env).get(relayGroup(region));

  return pickRelay(members, sid) ?? relayName(region, 0);
}

export function connector(env: Env, relay: string, sid: string): Connector {
  return async (events) => {
    const response = await env.RELAY.getByName(relay).fetch(`https://relay/session?sid=${encodeURIComponent(sid)}`, {
      headers: { Upgrade: "websocket" },
    });

    if (response.webSocket === null) throw new Error(`relay ${relay} refused the session: ${response.status}`);

    return new SocketLink(response.webSocket, events);
  };
}
