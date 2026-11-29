// Network-wide rules, advertised in ISUPPORT and enforced by sessions and channels alike.
import { Casemapping, type ModeSpec } from "@nosplit/protocol";

export const CASEMAPPING = Casemapping.Ascii;
export const CHANTYPES = "#";
export const NICKLEN = 30;
export const CHANNELLEN = 64;
export const TOPICLEN = 390;
export const USERLEN = 16;
export const REALNAMELEN = 128;
export const AWAYLEN = 390;

// Mode letters, one object per kind of target: membership prefixes, users, channels.
export const MemberMode = { Op: "o", Voice: "v" } as const;

export type MemberMode = (typeof MemberMode)[keyof typeof MemberMode];

export const UserMode = { Invisible: "i", Oper: "o", Wallops: "w" } as const;

export type UserMode = (typeof UserMode)[keyof typeof UserMode];

export const ChannelMode = {
  Ban: "b",
  Except: "e",
  InviteExcept: "I",
  Key: "k",
  Limit: "l",
  NoCtcp: "C",
  InviteOnly: "i",
  Moderated: "m",
  NoExternal: "n",
  Private: "p",
  Secret: "s",
  TopicLock: "t",
  Auditorium: "u",
} as const;

export type ChannelMode = (typeof ChannelMode)[keyof typeof ChannelMode];

// Membership modes, highest first, and the prefix each shows as.
export const PREFIX_MODES = `${MemberMode.Op}${MemberMode.Voice}`;
export const PREFIX_CHARS = "@+";

export function prefixOf(mode: string): string {
  return PREFIX_CHARS[PREFIX_MODES.indexOf(mode)] ?? "";
}

// User modes: i and w are self-set, o comes from OPER (004, MODE).
export const USER_MODES = `${UserMode.Invisible}${UserMode.Oper}${UserMode.Wallops}`;

// Channel modes a new channel starts with.
export const DEFAULT_CHANNEL_MODES = `${ChannelMode.NoExternal}${ChannelMode.TopicLock}`;

// Channel modes by CHANMODES group (lists, always a param, a param when set, flags), plus prefixes.
const { Ban, Except, InviteExcept, Key, Limit, NoCtcp, InviteOnly, Moderated, NoExternal, Private, Secret, TopicLock, Auditorium } = ChannelMode;

export const CHANNEL_MODES: ModeSpec = {
  lists: `${Ban}${Except}${InviteExcept}`,
  always: Key,
  onSet: Limit,
  flags: `${NoCtcp}${InviteOnly}${Moderated}${NoExternal}${Private}${Secret}${TopicLock}${Auditorium}`,
  prefixes: PREFIX_MODES,
};

export const KEYLEN = 23;
export const KICKLEN = 390;

// Entries per b, e and I list.
export const MAXLIST = 100;
export const STATUSMSG = PREFIX_CHARS;

// PRIVMSG and NOTICE targets per line.
export const MAXTARGETS = 4;

// ircv3: nicks one session may MONITOR, and messages one CHATHISTORY reply may carry.
export const MONITOR_LIMIT = 100;
export const CHATHISTORY_LIMIT = 100;

export function isupportTokens(network: string): readonly string[] {
  return [
    `AWAYLEN=${AWAYLEN}`,
    `CASEMAPPING=${CASEMAPPING}`,
    "CHANLIMIT=#:100",
    `CHANMODES=${CHANNEL_MODES.lists},${CHANNEL_MODES.always},${CHANNEL_MODES.onSet},${CHANNEL_MODES.flags}`,
    `CHANNELLEN=${CHANNELLEN}`,
    `CHANTYPES=${CHANTYPES}`,
    `CHATHISTORY=${CHATHISTORY_LIMIT}`,
    // LIST masks (M), negated masks (N) and user counts (U).
    "ELIST=MNU",
    `EXCEPTS=${Except}`,
    `INVEX=${InviteExcept}`,
    `KEYLEN=${KEYLEN}`,
    `KICKLEN=${KICKLEN}`,
    `MAXLIST=${CHANNEL_MODES.lists}:${MAXLIST}`,
    "MODES=4",
    `MONITOR=${MONITOR_LIMIT}`,
    "MSGREFTYPES=msgid,timestamp",
    `NETWORK=${network}`,
    `NICKLEN=${NICKLEN}`,
    `PREFIX=(${PREFIX_MODES})${PREFIX_CHARS}`,
    `STATUSMSG=${STATUSMSG}`,
    `TARGMAX=JOIN:,KICK:4,LIST:,NAMES:,NOTICE:${MAXTARGETS},PART:,PRIVMSG:${MAXTARGETS},USERHOST:5,WHOIS:1`,
    `TOPICLEN=${TOPICLEN}`,
    `USERLEN=${USERLEN}`,
    "UTF8ONLY",
    "WHOX",
  ];
}
