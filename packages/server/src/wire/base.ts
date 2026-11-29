import * as v from "valibot";

// What every other wire module builds on. Schemas use v.object, never strict: a newer peer's extra fields pass,
// and readers keep the parsed value itself (shared/decode.ts), so forwarding or storing it drops nothing.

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

// Ops a session asks a channel to apply. The relay adds the sender's sid; the channel knows the relay from the link.
export const OpKind = {
  Join: "join",
  Part: "part",
  Message: "message",
  Topic: "topic",
  Nick: "nick",
  Quit: "quit",
  Attach: "attach",
  Away: "away",
  Account: "account",
  Mode: "mode",
  Kick: "kick",
  Invite: "invite",
  Setname: "setname",
  History: "history",
} as const;

export type OpKind = (typeof OpKind)[keyof typeof OpKind];

export const ChatCommand = { Privmsg: "PRIVMSG", Notice: "NOTICE", Tagmsg: "TAGMSG" } as const;

export type ChatCommand = (typeof ChatCommand)[keyof typeof ChatCommand];

// A readonly array of `item`, so derived types keep the readonly arrays the code passes around.
export function list<T extends v.GenericSchema>(item: T) {
  return v.pipe(v.array(item), v.readonly());
}

export const UserSchema = v.object({
  nick: v.string(),
  user: v.string(),
  host: v.string(),
  realname: v.string(),
  account: v.nullable(v.string()),
  // Away message, absent when here. Shown in WHO, WHOIS, USERHOST, DMs and away-notify.
  away: v.optional(v.string()),
  // User modes held, e.g. "io". WHO hides +i users from strangers; o marks operators.
  modes: v.optional(v.string()),
  // Connected over TLS or wss (WHOIS 671).
  secure: v.optional(v.boolean()),
});

export type User = v.InferOutput<typeof UserSchema>;

// Client-only tags (+draft/react etc.) carried with a message, in order.
export const TagPairsSchema = list(v.pipe(v.tuple([v.string(), v.string()]), v.readonly()));

export type TagPairs = v.InferOutput<typeof TagPairsSchema>;

// Entries every event has.
export const EVENT_BASE = {
  // Dedupe key: msgid for messages, "quit:<sid>" for quits, "nick:<sid>:<n>" for nick changes.
  id: v.string(),
  at: v.number(),
  sid: v.string(),
  from: UserSchema,
};

export const TopicSchema = v.object({ text: v.string(), by: v.string(), at: v.number() });

export type Topic = v.InferOutput<typeof TopicSchema>;

export const MemberSchema = v.object({
  sid: v.string(),
  relay: v.string(),
  user: UserSchema,
  // Membership prefix modes held, highest first, e.g. "ov".
  modes: v.string(),
  joinedAt: v.number(),
});

export type Member = v.InferOutput<typeof MemberSchema>;
