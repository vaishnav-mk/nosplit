import { message } from "@nosplit/protocol";

import { EventKind, type AwayEvent, type NetworkEvent } from "../../../wire/events.ts";
import { Cap } from "../../registration/caps.ts";
import { sourceOf, type Renderer } from "../renderers.ts";

// https://ircv3.net/specs/extensions/away-notify: only for clients with the cap, never to the user itself.
export const renderAway: Renderer<AwayEvent> = (view, event) => {
  if (!view.caps.has(Cap.AwayNotify) || event.sid === view.sid) return null;

  return message("AWAY", event.from.away === undefined ? [] : [event.from.away], sourceOf(event.from));
};

// away-notify also announces a joiner who is already away, right after its JOIN.
export function awayOnJoin(event: NetworkEvent): AwayEvent | null {
  if (event.kind !== EventKind.Join || event.from.away === undefined) return null;

  return { kind: EventKind.Away, id: `${event.id}:away`, at: event.at, sid: event.sid, from: event.from };
}
