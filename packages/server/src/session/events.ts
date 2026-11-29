import { trackModeration } from "../commands/moderation.ts";
import type { NetworkEvent } from "../wire/events.ts";
import type { EventFrame } from "./link.ts";
import { awayOnJoin } from "./renderers/away.ts";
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

  if (event.kind === "part" && event.sid === state.sid) state.leave(event.channel);

  trackModeration(state, event);

  // accounts: WALLOPS reach every session; only +w ones show it. A KILL ends this session after it shows.
  if (event.kind === "wallops" && !state.modes.includes("w")) return;

  sink.deliver(event, frame.channel === null);

  if (event.kind === "kill") void sink.quit(`Killed (${event.from.nick} (${event.reason}))`);

  const away = awayOnJoin(event);

  if (away !== null) sink.deliver(away, false);
}
