import * as v from "valibot";

import { AccountChangeSchema, AccountOutcomeSchema, CredentialsSchema, KillRequestSchema, WallopsRequestSchema } from "./accounts.ts";
import { list } from "./base.ts";
import { ChannelViewSchema, NetworkEventSchema, SequencedSchema } from "./events.ts";
import { MonitorReplySchema, MonitorRequestSchema, SetnameRequestSchema } from "./ircv3.ts";
import { InviteDeliverySchema } from "./modes.ts";
import { ChannelOpSchema, OpLabelSchema, OpReplySchema } from "./ops.ts";
import { AwayRequestSchema, DmOutcomeSchema, LusersQuerySchema, LusersSchema, NickOwnerSchema, PresenceSchema, ProfileSchema, WhoQuerySchema, WhowasEntrySchema } from "./queries.ts";
import * as r from "./requests.ts";

export type { ChannelRequest, Counts, DirectMessage, Empty, Hello, Joined, ListEntry, NameQuery, NickClaim, Outcome, QuitRequest } from "./requests.ts";

export type { NickOwner } from "./queries.ts";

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

// The `t` of every frame between our own parts: session <-> relay, and relay <-> channel links.
export const FrameType = { Req: "req", Event: "event", Reply: "reply", Fail: "fail", Op: "op", Snapshot: "snapshot", Batch: "batch" } as const;

export type FrameType = (typeof FrameType)[keyof typeof FrameType];

function request<K extends RequestKind, B extends v.GenericSchema>(kind: K, body: B) {
  return v.object({ t: v.literal(FrameType.Req), id: v.number(), kind: v.literal(kind), body });
}

// Everything a session can ask its relay. Add a kind here, its reply in REPLIES and its handler in
// objects/relay/handlers/handlers.ts. An unknown kind fails this, and the relay answers with a fail frame (263).
export const SessionFrameSchema = v.variant("kind", [
  request(RequestKind.Hello, r.HelloSchema),
  request(RequestKind.Nick, r.NickClaimSchema),
  request(RequestKind.Op, r.ChannelRequestSchema),
  request(RequestKind.Dm, r.DirectMessageSchema),
  request(RequestKind.Invite, InviteDeliverySchema),
  request(RequestKind.Channel, r.NameQuerySchema),
  request(RequestKind.Whois, r.NameQuerySchema),
  request(RequestKind.Quit, r.QuitRequestSchema),
  request(RequestKind.Counts, r.EmptySchema),
  request(RequestKind.List, r.EmptySchema),
  request(RequestKind.Register, CredentialsSchema),
  request(RequestKind.Login, CredentialsSchema),
  request(RequestKind.Oper, CredentialsSchema),
  request(RequestKind.Account, AccountChangeSchema),
  request(RequestKind.Kill, KillRequestSchema),
  request(RequestKind.Wallops, WallopsRequestSchema),
  request(RequestKind.Away, AwayRequestSchema),
  request(RequestKind.Registered, PresenceSchema),
  request(RequestKind.Who, WhoQuerySchema),
  request(RequestKind.Profile, r.NameQuerySchema),
  request(RequestKind.Whowas, r.NameQuerySchema),
  request(RequestKind.Lusers, LusersQuerySchema),
  request(RequestKind.Setname, SetnameRequestSchema),
  request(RequestKind.Monitor, MonitorRequestSchema),
]);

export type SessionFrame = v.InferOutput<typeof SessionFrameSchema>;

// What a relay needs to answer a request it can't read: the id for the fail frame.
export const RequestLabelSchema = v.object({ id: v.number(), kind: v.string() });

// The reply to each request kind. The session checks a reply against the kind it asked.
export const REPLIES = {
  [RequestKind.Hello]: r.OutcomeSchema,
  [RequestKind.Nick]: r.OutcomeSchema,
  [RequestKind.Op]: OpReplySchema,
  [RequestKind.Dm]: DmOutcomeSchema,
  [RequestKind.Invite]: r.OutcomeSchema,
  [RequestKind.Channel]: v.nullable(ChannelViewSchema),
  [RequestKind.Whois]: v.nullable(NickOwnerSchema),
  [RequestKind.Quit]: r.OutcomeSchema,
  [RequestKind.Counts]: r.CountsSchema,
  [RequestKind.List]: list(r.ListEntrySchema),
  [RequestKind.Register]: AccountOutcomeSchema,
  [RequestKind.Login]: AccountOutcomeSchema,
  [RequestKind.Oper]: r.OutcomeSchema,
  [RequestKind.Account]: r.OutcomeSchema,
  [RequestKind.Kill]: r.OutcomeSchema,
  [RequestKind.Wallops]: r.OutcomeSchema,
  [RequestKind.Away]: r.OutcomeSchema,
  [RequestKind.Registered]: r.OutcomeSchema,
  [RequestKind.Who]: list(NickOwnerSchema),
  [RequestKind.Profile]: v.nullable(ProfileSchema),
  [RequestKind.Whowas]: list(WhowasEntrySchema),
  [RequestKind.Lusers]: LusersSchema,
  [RequestKind.Setname]: r.OutcomeSchema,
  [RequestKind.Monitor]: MonitorReplySchema,
} satisfies { readonly [K in RequestKind]: v.GenericSchema };

export type RequestOf<K extends RequestKind> = Extract<SessionFrame, { readonly kind: K }>["body"];

export type ReplyOf<K extends RequestKind> = v.InferOutput<(typeof REPLIES)[K]>;

export type RelayRequests = { readonly [K in RequestKind]: { readonly req: RequestOf<K>; readonly res: ReplyOf<K> } };

// Reply bodies are checked by the session against the request's kind (REPLIES), so the frame leaves them open.
export const RelayFrameSchema = v.variant("t", [
  v.object({ t: v.literal(FrameType.Event), channel: v.nullable(v.string()), seq: v.number(), event: NetworkEventSchema }),
  v.object({ t: v.literal(FrameType.Reply), id: v.number(), body: v.unknown() }),
  v.object({ t: v.literal(FrameType.Fail), id: v.number(), error: v.string() }),
]);

export type RelayFrame = v.InferOutput<typeof RelayFrameSchema>;

// Every frame's `t`, and the id of a reply: enough to fail its pending request when the rest can't be read.
export const FrameLabelSchema = v.looseObject({ t: v.string(), id: v.optional(v.number()) });

export type FrameLabel = v.InferOutput<typeof FrameLabelSchema>;

// Relay <-> channel link.
export const LinkFrameSchema = v.object({ t: v.literal(FrameType.Op), id: v.number(), sid: v.string(), op: ChannelOpSchema });

export type LinkFrame = v.InferOutput<typeof LinkFrameSchema>;

// What a channel needs to answer a link frame it can't read with a 400.
export const LinkFrameLabelSchema = v.object({ id: v.number(), sid: v.optional(v.string()), op: OpLabelSchema });

export const ChannelFrameSchema = v.variant("t", [
  v.object({ t: v.literal(FrameType.Snapshot), view: ChannelViewSchema }),
  v.object({ t: v.literal(FrameType.Event), item: SequencedSchema }),
  v.object({ t: v.literal(FrameType.Reply), id: v.number(), reply: OpReplySchema }),
  // limits: several of the above in order, to relays that link with BATCH_HEADER. Each is checked on its own, so
  // one the relay can't read drops alone.
  v.object({ t: v.literal(FrameType.Batch), frames: list(FrameLabelSchema) }),
]);

export type ChannelFrame = v.InferOutput<typeof ChannelFrameSchema>;

// A relay that understands batch frames says so when it links.
export const BATCH_HEADER = "X-Nosplit-Batch";

// Bump when a wire change isn't additive, or needs new request or op kinds on both sides (docs/extending.md).
// Sessions send it when they dial their relay, relays when they link to a channel; a lower peer restarts.
export const WIRE_VERSION = 1;
export const WIRE_HEADER = "X-Nosplit-Wire";
