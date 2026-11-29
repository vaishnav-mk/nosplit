import { message } from "@nosplit/protocol";

import type { InviteEvent } from "../../../wire/modes.ts";
import { Cap } from "../../registration/caps.ts";
import { sourceOf, type Renderer } from "../renderers.ts";

// The invitee always sees it; other ops only with invite-notify.
export const renderInvite: Renderer<InviteEvent> = (view, event) => {
  if (view.sid !== event.target && !(view.caps.has(Cap.InviteNotify) && event.to.includes(view.sid))) return null;

  return message("INVITE", [event.nick, event.channel], sourceOf(event.from));
};
