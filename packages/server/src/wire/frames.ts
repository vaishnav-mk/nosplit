import type { AccountChange, AccountOutcome, Credentials, KillRequest, WallopsRequest } from "./accounts.ts";
import type { ChannelView, ChatEvent, NetworkEvent, Sequenced, User } from "./events.ts";
import type { MonitorReply, MonitorRequest, SetnameRequest } from "./ircv3.ts";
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

export const RequestKind = {
  Hello: "hello",
  Nick: "nick",
  Op: "op",
  Dm: "dm",
  Invite: "invite",
  Channel: "channel",
  Whois: "whois",
  Quit: "quit",
  Counts: "counts",
  List: "list",
  Register: "register",
  Login: "login",
  Oper: "oper",
  Account: "account",
  Kill: "kill",
  Wallops: "wallops",
  Away: "away",
  Registered: "registered",
  Who: "who",
  Profile: "profile",
  Whowas: "whowas",
  Lusers: "lusers",
  Setname: "setname",
  Monitor: "monitor",
} as const;

export type RequestKind = (typeof RequestKind)[keyof typeof RequestKind];

// Everything a session can ask its relay, with the reply type of each.
// Add a kind here and its handler in objects/relay/handlers/handlers.ts.
export interface RelayRequests {
  readonly [RequestKind.Hello]: { readonly req: Hello; readonly res: Outcome };
  readonly [RequestKind.Nick]: { readonly req: NickClaim; readonly res: Outcome };
  readonly [RequestKind.Op]: { readonly req: ChannelRequest; readonly res: OpReply };
  readonly [RequestKind.Dm]: { readonly req: DirectMessage; readonly res: DmOutcome };
  readonly [RequestKind.Invite]: { readonly req: InviteDelivery; readonly res: Outcome };
  readonly [RequestKind.Channel]: { readonly req: NameQuery; readonly res: ChannelView | null };
  readonly [RequestKind.Whois]: { readonly req: NameQuery; readonly res: NickOwner | null };
  readonly [RequestKind.Quit]: { readonly req: QuitRequest; readonly res: Outcome };
  readonly [RequestKind.Counts]: { readonly req: Empty; readonly res: Counts };
  readonly [RequestKind.List]: { readonly req: Empty; readonly res: readonly ListEntry[] };
  readonly [RequestKind.Register]: { readonly req: Credentials; readonly res: AccountOutcome };
  readonly [RequestKind.Login]: { readonly req: Credentials; readonly res: AccountOutcome };
  readonly [RequestKind.Oper]: { readonly req: Credentials; readonly res: Outcome };
  readonly [RequestKind.Account]: { readonly req: AccountChange; readonly res: Outcome };
  readonly [RequestKind.Kill]: { readonly req: KillRequest; readonly res: Outcome };
  readonly [RequestKind.Wallops]: { readonly req: WallopsRequest; readonly res: Outcome };
  readonly [RequestKind.Away]: { readonly req: AwayRequest; readonly res: Outcome };
  readonly [RequestKind.Registered]: { readonly req: Presence; readonly res: Outcome };
  readonly [RequestKind.Who]: { readonly req: WhoQuery; readonly res: readonly NickOwner[] };
  readonly [RequestKind.Profile]: { readonly req: NameQuery; readonly res: Profile | null };
  readonly [RequestKind.Whowas]: { readonly req: NameQuery; readonly res: readonly WhowasEntry[] };
  readonly [RequestKind.Lusers]: { readonly req: LusersQuery; readonly res: Lusers };
  readonly [RequestKind.Setname]: { readonly req: SetnameRequest; readonly res: Outcome };
  readonly [RequestKind.Monitor]: { readonly req: MonitorRequest; readonly res: MonitorReply };
}

export type RequestOf<K extends RequestKind> = RelayRequests[K]["req"];

export type ReplyOf<K extends RequestKind> = RelayRequests[K]["res"];

// The `t` of every frame between our own parts: session <-> relay, and relay <-> channel links.
export const FrameType = { Req: "req", Event: "event", Reply: "reply", Fail: "fail", Op: "op", Snapshot: "snapshot", Batch: "batch" } as const;

export type FrameType = (typeof FrameType)[keyof typeof FrameType];

export type SessionFrame = {
  readonly [K in RequestKind]: { readonly t: typeof FrameType.Req; readonly id: number; readonly kind: K; readonly body: RequestOf<K> };
}[RequestKind];

export type RelayFrame =
  | { readonly t: typeof FrameType.Event; readonly channel: string | null; readonly seq: number; readonly event: NetworkEvent }
  | { readonly t: typeof FrameType.Reply; readonly id: number; readonly body: ReplyOf<RequestKind> }
  | { readonly t: typeof FrameType.Fail; readonly id: number; readonly error: string };

// Relay <-> channel link.
export type LinkFrame = { readonly t: typeof FrameType.Op; readonly id: number; readonly sid: string; readonly op: ChannelOp };

export type ChannelFrame =
  | { readonly t: typeof FrameType.Snapshot; readonly view: ChannelView }
  | { readonly t: typeof FrameType.Event; readonly item: Sequenced }
  | { readonly t: typeof FrameType.Reply; readonly id: number; readonly reply: OpReply }
  // limits: several of the above in order, to relays that link with BATCH_HEADER.
  | { readonly t: typeof FrameType.Batch; readonly frames: readonly ChannelFrame[] };

// A relay that understands batch frames says so when it links.
export const BATCH_HEADER = "X-Nosplit-Batch";

// Bump when a wire change isn't additive, or needs new request or op kinds on both sides (docs/extending.md).
// Sessions send it when they dial their relay, relays when they link to a channel; a lower peer restarts.
export const WIRE_VERSION = 1;
export const WIRE_HEADER = "X-Nosplit-Wire";
