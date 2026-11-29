import type { User } from "./events.ts";
import type { NickOwner } from "./frames.ts";

// Request and reply types for WHO, WHOIS, WHOWAS, AWAY and LUSERS (see RelayRequests in frames.ts).

export interface AwayRequest {
  readonly id: string;
  // The session's user with its new away state.
  readonly user: User;
}

export interface Presence {
  readonly user: User;
}

export interface WhoQuery {
  readonly mask: string;
}

export interface DmOutcome {
  readonly ok: boolean;
  // The recipient's away message, for RPL_AWAY on PRIVMSG.
  readonly away?: string | undefined;
}

export interface ProfileChannel {
  readonly name: string;
  // The member's prefix modes, highest first.
  readonly modes: string;
  // The channel's modes when the relay knows them (+s/+p hide it from WHOIS).
  readonly channelModes?: string | undefined;
}

// What the target's relay knows about one of its sessions.
export interface SessionProfile {
  readonly channels: readonly ProfileChannel[];
  readonly signon?: number | undefined;
  // Last PRIVMSG or NOTICE, for idle time.
  readonly active?: number | undefined;
}

export interface WhowasEntry {
  readonly user: User;
  // When the nick was released.
  readonly at: number;
}

// fixups: the welcome burst takes a relay-cached answer; the LUSERS command always counts afresh.
export interface LusersQuery {
  readonly cached?: boolean | undefined;
}

// One user shard's share of LUSERS.
export interface UserCounts {
  readonly users: number;
  readonly invisible: number;
  readonly unregistered: number;
  readonly opers: number;
}

// The "directory" object's part of LUSERS: channels formed and the peak user count.
export interface LusersSummary {
  readonly channels: number;
  readonly max: number;
}

export interface Lusers {
  readonly users: number;
  readonly invisible: number;
  readonly unregistered: number;
  readonly opers: number;
  readonly channels: number;
  readonly max: number;
}

export interface Profile {
  readonly owner: NickOwner;
  readonly channels: readonly ProfileChannel[];
  readonly signon: number;
  readonly active: number;
}
