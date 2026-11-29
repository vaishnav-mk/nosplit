import { message } from "@nosplit/protocol";

import type { KickEvent } from "../../../wire/modes.ts";
import { sourceOf, type Renderer } from "../renderers.ts";

export const renderKick: Renderer<KickEvent> = (_view, event) =>
  message("KICK", [event.channel, event.nick, event.reason], sourceOf(event.from));
