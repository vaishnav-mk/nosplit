import { trackModeration } from "../../commands/channels/moderation.ts";
import { UserMode } from "../../shared/irc/limits.ts";
import { EventKind, type NetworkEvent } from "../../wire/events.ts";
import { awayOnJoin } from "../output/renderers/away.ts";
import type { EventFrame } from "../uplink/link.ts";
import type { SessionState } from "./state.ts";

// What an event pushed by the relay can do to the session it reaches.
export interface EventSink {
  readonly state: SessionState;
  // received: handed over as a DM recipient (channel-less frame).
  deliver(event: NetworkEvent, received: boolean): void;
  quit(reason: string): Promise<void>;
}

// An event from the relay: track our own channel state, then render it.
export function onEvent(sink: EventSink, frame: EventFrame): void {
  const { state } = sink;
  const { event } = frame;

  if (frame.channel !== null) state.seen(frame.channel, frame.seq);

  if (event.kind === EventKind.Part && event.sid === state.sid) state.leave(event.channel);

  trackModeration(state, event);

  // accounts: WALLOPS reach every session; only +w ones show it. A KILL ends this session after it shows.
  if (event.kind === EventKind.Wallops && !state.modes.includes(UserMode.Wallops)) return;

  sink.deliver(event, frame.channel === null);

  if (event.kind === EventKind.Kill) void sink.quit(`Killed (${event.from.nick} (${event.reason}))`);

  const away = awayOnJoin(event);

  if (away !== null) sink.deliver(away, false);
}
