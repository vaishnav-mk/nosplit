import { formatModes, message } from "@nosplit/protocol";

import type { ModeEvent } from "../../../wire/modes.ts";
import { sourceOf, type Renderer } from "../renderers.ts";

export const renderMode: Renderer<ModeEvent> = (_view, event) =>
  message("MODE", [event.channel, ...formatModes(event.changes)], sourceOf(event.from));
