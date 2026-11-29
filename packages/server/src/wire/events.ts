// Network events: what objects broadcast and sessions render. Internal, typed, never revalidated.
import type { MonitorEvent, SetnameEvent } from "./ircv3.ts";
import type { InviteEvent, KickEvent, ModeEvent } from "./modes.ts";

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
  readonly kind: "join";
  readonly channel: string;
  // For relay replicas: the joiner's starting membership modes ("o" for the first joiner) and relay.
  readonly modes: string;
  readonly relay: string;
}

export interface PartEvent extends EventBase {
  readonly kind: "part";
  readonly channel: string;
  readonly reason: string | null;
}

export interface ChatEvent extends EventBase {
  readonly kind: "message";
  readonly command: "PRIVMSG" | "NOTICE" | "TAGMSG";
  // A channel name or the recipient's nick as the sender typed it.
  readonly target: string;
  readonly text: string;
  readonly tags: TagPairs;
  // STATUSMSG (PRIVMSG @#chan): the prefixes typed, and the only members (sids) who see it.
  readonly status?: string | undefined;
  readonly to?: readonly string[] | undefined;
}

export interface TopicEvent extends EventBase {
  readonly kind: "topic";
  readonly channel: string;
  readonly topic: string;
}

export interface NickEvent extends EventBase {
  readonly kind: "nick";
  readonly nick: string;
}

export interface QuitEvent extends EventBase {
  readonly kind: "quit";
  readonly reason: string;
}

// `from` carries the new away state: from.away is the message, absent when back.
export interface AwayEvent extends EventBase {
  readonly kind: "away";
}

// account-notify: `from` carries the new account (null after logout). Id "account:<sid>:<n>", shared by every channel.
export interface AccountEvent extends EventBase {
  readonly kind: "account";
}

// Delivered only to the killed session, which then quits. `from` is the operator.
export interface KillEvent extends EventBase {
  readonly kind: "kill";
  readonly reason: string;
}

// Broadcast to every relay; sessions without user mode +w drop it.
export interface WallopsEvent extends EventBase {
  readonly kind: "wallops";
  readonly text: string;
}

export type NetworkEvent = JoinEvent | PartEvent | ChatEvent | TopicEvent | NickEvent | QuitEvent | AwayEvent | AccountEvent | KillEvent | WallopsEvent | ModeEvent | KickEvent | InviteEvent | SetnameEvent | MonitorEvent;

export type EventKind = NetworkEvent["kind"];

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
