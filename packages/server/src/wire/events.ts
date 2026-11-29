// Network events: what objects broadcast and sessions render. Internal, typed, never revalidated.
import type { MonitorEvent, SetnameEvent } from "./ircv3.ts";
import type { InviteEvent, KickEvent, ModeEvent } from "./modes.ts";

// Wire values: objects on old and new code exchange these during a deploy, so a value never changes.
export const EventKind = {
  Join: "join",
  Part: "part",
  Message: "message",
  Topic: "topic",
  Nick: "nick",
  Quit: "quit",
  Away: "away",
  Account: "account",
  Kill: "kill",
  Wallops: "wallops",
  Mode: "mode",
  Kick: "kick",
  Invite: "invite",
  Setname: "setname",
  Monitor: "monitor",
} as const;

export type EventKind = (typeof EventKind)[keyof typeof EventKind];

export const ChatCommand = { Privmsg: "PRIVMSG", Notice: "NOTICE", Tagmsg: "TAGMSG" } as const;

export type ChatCommand = (typeof ChatCommand)[keyof typeof ChatCommand];

export interface User {
  readonly nick: string;
  readonly user: string;
  readonly host: string;
  readonly realname: string;
  readonly account: string | null;
  // Away message, absent when here. Shown in WHO, WHOIS, USERHOST, DMs and away-notify.
  readonly away?: string | undefined;
  // User modes held, e.g. "io". WHO hides +i users from strangers; o marks operators.
  readonly modes?: string | undefined;
  // Connected over TLS or wss (WHOIS 671).
  readonly secure?: boolean | undefined;
}

// Client-only tags (+draft/react etc.) carried with a message, in order.
export type TagPairs = readonly (readonly [string, string])[];

export interface EventBase {
  // Dedupe key: msgid for messages, "quit:<sid>" for quits, "nick:<sid>:<n>" for nick changes.
  readonly id: string;
  readonly at: number;
  readonly sid: string;
  readonly from: User;
}

export interface JoinEvent extends EventBase {
  readonly kind: typeof EventKind.Join;
  readonly channel: string;
  // For relay replicas: the joiner's starting membership modes ("o" for the first joiner) and relay.
  readonly modes: string;
  readonly relay: string;
}

export interface PartEvent extends EventBase {
  readonly kind: typeof EventKind.Part;
  readonly channel: string;
  readonly reason: string | null;
}

export interface ChatEvent extends EventBase {
  readonly kind: typeof EventKind.Message;
  readonly command: ChatCommand;
  // A channel name or the recipient's nick as the sender typed it.
  readonly target: string;
  readonly text: string;
  readonly tags: TagPairs;
  // STATUSMSG (PRIVMSG @#chan): the prefixes typed, and the only members (sids) who see it.
  readonly status?: string | undefined;
  readonly to?: readonly string[] | undefined;
}

export interface TopicEvent extends EventBase {
  readonly kind: typeof EventKind.Topic;
  readonly channel: string;
  readonly topic: string;
}

export interface NickEvent extends EventBase {
  readonly kind: typeof EventKind.Nick;
  readonly nick: string;
}

export interface QuitEvent extends EventBase {
  readonly kind: typeof EventKind.Quit;
  readonly reason: string;
}

// `from` carries the new away state: from.away is the message, absent when back.
export interface AwayEvent extends EventBase {
  readonly kind: typeof EventKind.Away;
}

// account-notify: `from` carries the new account (null after logout). Id "account:<sid>:<n>", shared by every channel.
export interface AccountEvent extends EventBase {
  readonly kind: typeof EventKind.Account;
}

// Delivered only to the killed session, which then quits. `from` is the operator.
export interface KillEvent extends EventBase {
  readonly kind: typeof EventKind.Kill;
  readonly reason: string;
}

// Broadcast to every relay; sessions without user mode +w drop it.
export interface WallopsEvent extends EventBase {
  readonly kind: typeof EventKind.Wallops;
  readonly text: string;
}

export type NetworkEvent = JoinEvent | PartEvent | ChatEvent | TopicEvent | NickEvent | QuitEvent | AwayEvent | AccountEvent | KillEvent | WallopsEvent | ModeEvent | KickEvent | InviteEvent | SetnameEvent | MonitorEvent;

export interface Topic {
  readonly text: string;
  readonly by: string;
  readonly at: number;
}

export interface Member {
  readonly sid: string;
  readonly relay: string;
  readonly user: User;
  // Membership prefix modes held, highest first, e.g. "ov".
  readonly modes: string;
  readonly joinedAt: number;
}

export interface ChannelView {
  readonly name: string;
  readonly seq: number;
  readonly topic: Topic | null;
  readonly members: readonly Member[];
  // fixups: flag modes set, sorted ("nst"). Absent from channels on older code; +s/+p hide the channel from non-members.
  readonly modes?: string | undefined;
}

export interface Sequenced {
  readonly seq: number;
  readonly event: NetworkEvent;
}
