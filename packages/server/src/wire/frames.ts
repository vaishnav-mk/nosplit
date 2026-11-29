import type { AccountChange, AccountOutcome, Credentials, KillRequest, WallopsRequest } from "./accounts.ts";
import type { MonitorReply, MonitorRequest, SetnameRequest } from "./ircv3.ts";
import type { ChannelView, ChatEvent, NetworkEvent, Sequenced, User } from "./events.ts";
import type { InviteDelivery } from "./modes.ts";
import type { ChannelOp, OpReply } from "./ops.ts";
import type { AwayRequest, DmOutcome, Lusers, LusersQuery, Presence, Profile, WhoQuery, WhowasEntry } from "./queries.ts";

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
  // presence: finished registration (older sessions: assumed once they hold a nick), and MONITOR targets to watch again.
  readonly registered?: boolean | undefined;
  readonly monitor?: readonly string[] | undefined;
}

export interface NickClaim {
  readonly id: string;
  readonly user: User;
  readonly old: string | null;
}

export interface ChannelRequest {
  readonly channel: string;
  readonly op: ChannelOp;
  // limits: false when the session shows no NAMES after a JOIN (draft/no-implicit-names), so the join reply
  // carries no member list: in a channel of 50k that list is megabytes per join.
  readonly names?: boolean | undefined;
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
  // Finished registration; WHO masks and LUSERS count only registered users.
  readonly registered?: boolean | undefined;
}

export interface Counts {
  readonly users: number;
  readonly channels: number;
}

export interface ListEntry {
  readonly name: string;
  readonly users: number;
  readonly topic: string;
  // +s: LIST shows it to members only.
  readonly secret?: boolean | undefined;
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
  readonly dm: { readonly req: DirectMessage; readonly res: DmOutcome };
  readonly invite: { readonly req: InviteDelivery; readonly res: Outcome };
  readonly channel: { readonly req: NameQuery; readonly res: ChannelView | null };
  readonly whois: { readonly req: NameQuery; readonly res: NickOwner | null };
  readonly quit: { readonly req: QuitRequest; readonly res: Outcome };
  readonly counts: { readonly req: Empty; readonly res: Counts };
  readonly list: { readonly req: Empty; readonly res: readonly ListEntry[] };
  readonly register: { readonly req: Credentials; readonly res: AccountOutcome };
  readonly login: { readonly req: Credentials; readonly res: AccountOutcome };
  readonly oper: { readonly req: Credentials; readonly res: Outcome };
  readonly account: { readonly req: AccountChange; readonly res: Outcome };
  readonly kill: { readonly req: KillRequest; readonly res: Outcome };
  readonly wallops: { readonly req: WallopsRequest; readonly res: Outcome };
  readonly away: { readonly req: AwayRequest; readonly res: Outcome };
  readonly registered: { readonly req: Presence; readonly res: Outcome };
  readonly who: { readonly req: WhoQuery; readonly res: readonly NickOwner[] };
  readonly profile: { readonly req: NameQuery; readonly res: Profile | null };
  readonly whowas: { readonly req: NameQuery; readonly res: readonly WhowasEntry[] };
  readonly lusers: { readonly req: LusersQuery; readonly res: Lusers };
  readonly setname: { readonly req: SetnameRequest; readonly res: Outcome };
  readonly monitor: { readonly req: MonitorRequest; readonly res: MonitorReply };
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
  | { readonly t: "reply"; readonly id: number; readonly reply: OpReply }
  // limits: several of the above in order, to relays that link with BATCH_HEADER.
  | { readonly t: "batch"; readonly frames: readonly ChannelFrame[] };

// A relay that understands batch frames says so when it links.
export const BATCH_HEADER = "X-Nosplit-Batch";
