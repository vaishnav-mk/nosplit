// Network events: what objects broadcast and sessions render. Internal, typed, never revalidated.

export interface User {
  readonly nick: string;
  readonly user: string;
  readonly host: string;
  readonly realname: string;
  readonly account: string | null;
}

// Client-only tags (+draft/react etc.) carried with a message, in order.
export type TagPairs = readonly (readonly [string, string])[];

interface EventBase {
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
  readonly command: "PRIVMSG" | "NOTICE";
  // A channel name or the recipient's nick as the sender typed it.
  readonly target: string;
  readonly text: string;
  readonly tags: TagPairs;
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

export type NetworkEvent = JoinEvent | PartEvent | ChatEvent | TopicEvent | NickEvent | QuitEvent;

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
}

export interface Sequenced {
  readonly seq: number;
  readonly event: NetworkEvent;
}
