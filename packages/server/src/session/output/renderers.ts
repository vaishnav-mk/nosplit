import { formatSource, message, type Message } from "@nosplit/protocol";

import { CHANTYPES } from "../../shared/irc/limits.ts";
import { ChatCommand, type EventKind, type NetworkEvent, type User } from "../../wire/events.ts";
import { Cap } from "../registration/caps.ts";
import { account, kill, wallops } from "./renderers/account.ts";
import { renderAway } from "./renderers/away.ts";
import { renderInvite } from "./renderers/invite.ts";
import { renderKick } from "./renderers/kick.ts";
import { renderMode } from "./renderers/mode.ts";
import { monitor, setname } from "./renderers/setname.ts";

// What render.ts knows about the client it renders for.
export interface ClientView {
  readonly sid: string;
  readonly nick: string;
  readonly caps: ReadonlySet<string>;
  readonly server: string;
}

// Command and params of one event kind, before tags. Cap-dependent shapes (extended-join) live here.
export type Renderer<E extends NetworkEvent> = (view: ClientView, event: E) => Message | null;

export type Renderers = { readonly [K in EventKind]: Renderer<Extract<NetworkEvent, { kind: K }>> };

export function sourceOf(user: User): string {
  return formatSource({ nick: user.nick, user: user.user, host: user.host });
}

export function isChannel(target: string): boolean {
  return CHANTYPES.includes(target[0] ?? "");
}

export const RENDERERS: Renderers = {
  join: (view, event) =>
    view.caps.has(Cap.ExtendedJoin)
      ? message("JOIN", [event.channel, event.from.account ?? "*", event.from.realname], sourceOf(event.from))
      : message("JOIN", [event.channel], sourceOf(event.from)),
  part: (_view, event) =>
    message("PART", event.reason === null ? [event.channel] : [event.channel, event.reason], sourceOf(event.from)),
  message: (view, event) => {
    // STATUSMSG: only the members in `to` see it, addressed as typed (@#chan).
    if (event.to !== undefined && event.sid !== view.sid && !event.to.includes(view.sid)) return null;

    // A DM shows the recipient's current nick; the sender's echo shows what it typed.
    const target = isChannel(event.target) || event.sid === view.sid ? `${event.status ?? ""}${event.target}` : view.nick;

    return message(event.command, event.command === ChatCommand.Tagmsg ? [target] : [target, event.text], sourceOf(event.from));
  },
  topic: (_view, event) => message("TOPIC", [event.channel, event.topic], sourceOf(event.from)),
  nick: (_view, event) => message("NICK", [event.nick], sourceOf(event.from)),
  quit: (_view, event) => message("QUIT", [event.reason], sourceOf(event.from)),
  account,
  kill,
  wallops,
  away: renderAway,
  mode: renderMode,
  kick: renderKick,
  invite: renderInvite,
  setname,
  monitor,
};
