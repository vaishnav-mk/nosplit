import { versionTag } from "../../shared/net/version.ts";
import { isolateColo } from "../../shared/topology/regions.ts";
import type { ChannelView } from "../../wire/events.ts";
import type { ChannelLinks } from "./channels/links.ts";
import type { Attachment } from "./handlers/handlers.ts";

export interface RelayDebug {
  readonly name: string;
  // Where this object runs, and how many channel links it holds: placement and fan-out at a glance.
  readonly colo: string | null;
  readonly version: string;
  readonly links: number;
  readonly sessions: readonly Attachment[];
  readonly channels: readonly ChannelView[];
}

export interface RelayState {
  readonly name: string;
  readonly sockets: readonly WebSocket[];
  readonly links: ChannelLinks;
  readonly version: WorkerVersionMetadata;
}

// GET /api/debug/relay/<name>.
export async function relayDebug(state: RelayState): Promise<RelayDebug> {
  const sessions: Attachment[] = state.sockets.map((ws) => ws.deserializeAttachment());
  const channels = sessions.flatMap((session) => state.links.channelsOf(session.sid));
  const views = [...new Set(channels)].flatMap((name) => state.links.replica(name)?.view() ?? []);

  return { name: state.name, colo: await isolateColo(), version: versionTag(state.version), links: state.links.size, sessions, channels: views };
}
