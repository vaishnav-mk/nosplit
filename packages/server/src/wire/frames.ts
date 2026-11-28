import type { ChannelView, ChatEvent, NetworkEvent, Sequenced, User } from "./events.ts";
import type { ChannelOp, OpReply } from "./ops.ts";

export interface Joined {
  readonly name: string;
  readonly seq: number;
}

export interface Hello {
  readonly sid: string;
  // Channels the session is in, for reattach after a relay restart.
  readonly channels: readonly Joined[];
  // Null until the session holds a nick.
  readonly user: User | null;
}

export interface NickClaim {
  readonly id: string;
  readonly user: User;
  readonly old: string | null;
}

export interface ChannelRequest {
  readonly channel: string;
  readonly op: ChannelOp;
}

export interface DirectMessage {
  readonly to: string;
  readonly event: ChatEvent;
}

export interface NameQuery {
  readonly name: string;
}

export interface QuitRequest {
  readonly reason: string;
}

export interface Outcome {
  readonly ok: boolean;
}

export interface NickOwner {
  readonly sid: string;
  readonly relay: string;
  readonly user: User;
  readonly since: number;
}

export interface Counts {
  readonly users: number;
  readonly channels: number;
}

export interface ListEntry {
  readonly name: string;
  readonly users: number;
  readonly topic: string;
}

export interface Empty {
  readonly empty?: never;
}

// Everything a session can ask its relay, with the reply type of each.
// Add a kind here and its handler in objects/relay/handlers.ts.
export interface RelayRequests {
  readonly hello: { readonly req: Hello; readonly res: Outcome };
  readonly nick: { readonly req: NickClaim; readonly res: Outcome };
  readonly op: { readonly req: ChannelRequest; readonly res: OpReply };
  readonly dm: { readonly req: DirectMessage; readonly res: Outcome };
  readonly channel: { readonly req: NameQuery; readonly res: ChannelView | null };
  readonly whois: { readonly req: NameQuery; readonly res: NickOwner | null };
  readonly quit: { readonly req: QuitRequest; readonly res: Outcome };
  readonly counts: { readonly req: Empty; readonly res: Counts };
  readonly list: { readonly req: Empty; readonly res: readonly ListEntry[] };
}

export type RequestKind = keyof RelayRequests;

export type RequestOf<K extends RequestKind> = RelayRequests[K]["req"];

export type ReplyOf<K extends RequestKind> = RelayRequests[K]["res"];

export type SessionFrame = {
  readonly [K in RequestKind]: { readonly t: "req"; readonly id: number; readonly kind: K; readonly body: RequestOf<K> };
}[RequestKind];

export type RelayFrame =
  | { readonly t: "event"; readonly channel: string | null; readonly seq: number; readonly event: NetworkEvent }
  | { readonly t: "reply"; readonly id: number; readonly body: ReplyOf<RequestKind> }
  | { readonly t: "fail"; readonly id: number; readonly error: string };

// Relay <-> channel link.
export type LinkFrame = { readonly t: "op"; readonly id: number; readonly sid: string; readonly op: ChannelOp };

export type ChannelFrame =
  | { readonly t: "snapshot"; readonly view: ChannelView }
  | { readonly t: "event"; readonly item: Sequenced }
  | { readonly t: "reply"; readonly id: number; readonly reply: OpReply };
