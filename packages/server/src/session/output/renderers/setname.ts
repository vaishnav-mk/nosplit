import { message, RPL } from "@nosplit/protocol";

import type { MonitorEvent, SetnameEvent } from "../../../wire/ircv3.ts";
import { Cap } from "../../registration/caps.ts";
import { sourceOf, type Renderer } from "../renderers.ts";

// https://ircv3.net/specs/extensions/setname: only clients with the cap see it, the sender included.
export const setname: Renderer<SetnameEvent> = (view, event) =>
  view.caps.has(Cap.Setname) ? message("SETNAME", [event.from.realname], sourceOf(event.from)) : null;

// https://ircv3.net/specs/extensions/monitor: 730 may add !user@host; Ergo sends the nick alone, and so do we.
export const monitor: Renderer<MonitorEvent> = (view, event) =>
  message(event.online ? RPL.MONONLINE : RPL.MONOFFLINE, [view.nick, event.from.nick], view.server);
