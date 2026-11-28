// Relay requests for accounts and operators (wire/frames.ts RelayRequests). Passwords travel only on our own links.
import type { KillEvent, User, WallopsEvent } from "./events.ts";

export interface Credentials {
  readonly name: string;
  readonly password: string;
}

// The account's display name on success. "exists" answers a register, "failed" a login, nothing more specific.
export type AccountOutcome = { readonly ok: true; readonly account: string } | { readonly ok: false; readonly reason: "exists" | "failed" };

// The session's account or user modes changed: refresh the nick owner and every joined channel's member record.
export interface AccountChange {
  readonly id: string;
  readonly user: User;
}

export interface KillRequest {
  readonly nick: string;
  readonly event: KillEvent;
}

export interface WallopsRequest {
  readonly event: WallopsEvent;
}
