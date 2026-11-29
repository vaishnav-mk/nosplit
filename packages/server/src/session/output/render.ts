import { message, RPL, type Message } from "@nosplit/protocol";

import { visibleMembers } from "../../shared/irc/auditorium.ts";
import { ChannelMode, prefixOf } from "../../shared/irc/limits.ts";
import { ChatCommand, EventKind, type ChannelView, type NetworkEvent } from "../../wire/events.ts";
import { Cap } from "../registration/caps.ts";
import { msgidOf } from "./msgid.ts";
import { RENDERERS, sourceOf, type ClientView, type Renderer } from "./renderers.ts";

// The 353 trailing param budget, leaving room for ":server 353 nick = #channel :" in 512 bytes.
const NAMES_BYTES = 400;

// The only place that turns network events into lines for one client, deciding tags and caps.
// received: a DM as its recipient gets it, which a self-DM shows even without echo-message.
export function renderEvent(view: ClientView, event: NetworkEvent, received = false): Message | null {
  if (event.kind === EventKind.Message) {
    if (!received && event.sid === view.sid && !view.caps.has(Cap.EchoMessage)) return null;

    if (event.command === ChatCommand.Tagmsg && !view.caps.has(Cap.MessageTags)) return null;
  }

  // SAFETY: RENDERERS maps every kind to the renderer for exactly that kind's event.
  const render = RENDERERS[event.kind] as Renderer<NetworkEvent>;
  const body = render(view, event);

  if (body === null || event.kind === EventKind.Monitor) return body;

  const tags = new Map(body.tags);

  if (view.caps.has(Cap.MessageTags)) {
    if (event.kind === EventKind.Message) for (const [key, value] of event.tags) tags.set(key, value);

    // Message ids are random and CHATHISTORY looks them up; other ids name the session, so clients get a hash.
    tags.set("msgid", event.kind === EventKind.Message ? event.id : msgidOf(event.id));
  }

  if (view.caps.has(Cap.ServerTime)) tags.set("time", new Date(event.at).toISOString());

  if (view.caps.has(Cap.AccountTag) && event.from.account !== null) tags.set("account", event.from.account);

  return { ...body, tags };
}

// NAMES after a JOIN, which draft/no-implicit-names clients skip (https://ircv3.net/specs/extensions/no-implicit-names).
export function implicitNames(view: ClientView, channel: ChannelView): Message[] {
  return view.caps.has(Cap.NoImplicitNames) ? [] : namesReplies(view, channel);
}

// Membership prefixes as this client may see them: all with multi-prefix, else the highest.
export function prefixes(view: ClientView, modes: string): string {
  const shown = view.caps.has(Cap.MultiPrefix) ? modes : modes.slice(0, 1);

  return [...shown].map(prefixOf).join("");
}

// +s and +p channels hide from non-members in LIST, NAMES and WHO.
export function hidden(channel: ChannelView): boolean {
  return /[sp]/.test(channel.modes ?? "");
}

export function namesReplies(view: ClientView, channel: ChannelView): Message[] {
  // RFC 2812 3.2.5: "@" secret, "*" private, "=" public.
  const symbol = channel.modes?.includes(ChannelMode.Secret) === true ? "@" : channel.modes?.includes(ChannelMode.Private) === true ? "*" : "=";
  const replies: Message[] = [];
  let chunk: string[] = [];
  let bytes = channel.name.length + view.nick.length;

  for (const member of visibleMembers(channel.members, channel.modes, view.sid)) {
    const name = view.caps.has(Cap.UserhostInNames) ? sourceOf(member.user) : member.user.nick;
    const entry = `${prefixes(view, member.modes)}${name}`;

    if (chunk.length > 0 && bytes + entry.length + 1 > NAMES_BYTES) {
      replies.push(message(RPL.NAMREPLY, [view.nick, symbol, channel.name, chunk.join(" ")], view.server));
      chunk = [];
      bytes = channel.name.length + view.nick.length;
    }

    chunk.push(entry);
    bytes += entry.length + 1;
  }

  if (chunk.length > 0) replies.push(message(RPL.NAMREPLY, [view.nick, symbol, channel.name, chunk.join(" ")], view.server));

  replies.push(message(RPL.ENDOFNAMES, [view.nick, channel.name, "End of /NAMES list"], view.server));

  return replies;
}
