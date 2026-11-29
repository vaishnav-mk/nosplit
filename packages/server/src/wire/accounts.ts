// Relay requests for accounts and operators (wire/frames.ts REPLIES). Passwords travel only on our own links.
import * as v from "valibot";

import { UserSchema } from "./base.ts";
import { KillEventSchema, WallopsEventSchema } from "./events.ts";

export const CredentialsSchema = v.object({ name: v.string(), password: v.string() });

export type Credentials = v.InferOutput<typeof CredentialsSchema>;

// "exists" answers a register, "failed" a login, nothing more specific.
export const AccountFailure = { Exists: "exists", Failed: "failed" } as const;

export type AccountFailure = (typeof AccountFailure)[keyof typeof AccountFailure];

// The account's display name on success.
export const AccountOutcomeSchema = v.variant("ok", [v.object({ ok: v.literal(true), account: v.string() }), v.object({ ok: v.literal(false), reason: v.enum(AccountFailure) })]);

export type AccountOutcome = v.InferOutput<typeof AccountOutcomeSchema>;

// The session's account or user modes changed: refresh the nick owner and every joined channel's member record.
export const AccountChangeSchema = v.object({ id: v.string(), user: UserSchema });

export type AccountChange = v.InferOutput<typeof AccountChangeSchema>;

export const KillRequestSchema = v.object({ nick: v.string(), event: KillEventSchema });

export type KillRequest = v.InferOutput<typeof KillRequestSchema>;

export const WallopsRequestSchema = v.object({ event: WallopsEventSchema });

export type WallopsRequest = v.InferOutput<typeof WallopsRequestSchema>;
