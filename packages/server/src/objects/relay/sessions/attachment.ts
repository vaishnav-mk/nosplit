import * as v from "valibot";

import { Invalid, valid } from "../../../shared/decode.ts";

// What a relay keeps on each session socket. It outlives hibernation, so newer code reads what older code wrote.
export const AttachmentSchema = v.object({
  sid: v.string(),
  nick: v.nullable(v.string()),
  // queries: away message (RPL_AWAY on DMs), registration, signon and last message (WHOIS 317).
  away: v.optional(v.string()),
  registered: v.optional(v.boolean()),
  signon: v.optional(v.number()),
  active: v.optional(v.number()),
});

export type Attachment = v.InferOutput<typeof AttachmentSchema>;

// One that fails its schema reads as a session with no nick under its socket's sid; it is rewritten only when
// the session next changes, and the directory sweep frees a nick it held.
export function attachmentOf(sid: string, ws: Pick<WebSocket, "deserializeAttachment">): Attachment {
  const stored = ws.deserializeAttachment();

  return valid(AttachmentSchema, stored, Invalid.Row, { sid }) ? stored : { sid, nick: null };
}
