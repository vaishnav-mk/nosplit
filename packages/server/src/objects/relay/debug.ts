import { isolateColo } from "../../shared/topology/regions.ts";
import type { ChannelView } from "../../wire/events.ts";
import { WIRE_VERSION } from "../../wire/frames.ts";
import type { ChannelLinks } from "./channels/links.ts";
import type { Attachment } from "./handlers/handlers.ts";

export interface RelayDebug {
  readonly name: string;
  // Where this object runs, and how many channel links it holds: placement and fan-out at a glance.
  readonly colo: string | null;
  // The deploy this object runs (code updates are deferred, so it can lag) and the wire version it speaks.
  readonly version: string;
  readonly wire: number;
  // When this instance started: a reset (code update, wire restart, eviction) moves it.
  readonly started: number;
  readonly links: number;
  readonly sessions: readonly Attachment[];
  readonly channels: readonly ChannelView[];
}

export interface RelayState {
  readonly name: string;
  readonly sockets: readonly WebSocket[];
  readonly links: ChannelLinks;
  readonly version: WorkerVersionMetadata;
  readonly started: number;
}

// GET /api/debug/relay/<name>.
export async function relayDebug(state: RelayState): Promise<RelayDebug> {
  const sessions: Attachment[] = state.sockets.map((ws) => ws.deserializeAttachment());
  const channels = sessions.flatMap((session) => state.links.channelsOf(session.sid));
  const views = [...new Set(channels)].flatMap((name) => state.links.replica(name)?.view() ?? []);

  return { name: state.name, colo: await isolateColo(), version: `${state.version.timestamp} ${state.version.id}`, wire: WIRE_VERSION, started: state.started, links: state.links.size, sessions, channels: views };
}
