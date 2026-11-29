import { message } from "@nosplit/protocol";

import type { AccountEvent, KillEvent, WallopsEvent } from "../../../wire/events.ts";
import { Cap } from "../../registration/caps.ts";
import { sourceOf, type Renderer } from "../renderers.ts";

// https://ircv3.net/specs/extensions/account-notify. The client itself learns of its own login from 900/901.
export const account: Renderer<AccountEvent> = (view, event) =>
  view.caps.has(Cap.AccountNotify) && event.sid !== view.sid ? message("ACCOUNT", [event.from.account ?? "*"], sourceOf(event.from)) : null;

export const kill: Renderer<KillEvent> = (view, event) => message("KILL", [view.nick, event.reason], sourceOf(event.from));

export const wallops: Renderer<WallopsEvent> = (_view, event) => message("WALLOPS", [event.text], sourceOf(event.from));
