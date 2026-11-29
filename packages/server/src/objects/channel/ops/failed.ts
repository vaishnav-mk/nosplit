import { ERR } from "@nosplit/protocol";
import { match, P } from "ts-pattern";

import { decodeJson, Invalid, valid } from "../../../shared/decode.ts";
import { log } from "../../../shared/log.ts";
import { FrameType, LinkFrameLabelSchema, LinkFrameSchema, type ChannelFrame, type LinkFrame } from "../../../wire/frames.ts";
import { OpKind, type OpLabel, type OpRejected, type OpRequest } from "../../../wire/ops.ts";
import { applyOp, type Applied } from "./index.ts";
import type { OpContext } from "./types.ts";

// 400 for an op that couldn't be processed. The kind may be one this code doesn't know, so it isn't matched exhaustively.
export function failedReply(op: OpLabel): OpRejected {
  const command = match(op)
    .with({ kind: OpKind.Message, command: P.string }, ({ command: chat }) => chat)
    .otherwise(({ kind }) => kind.toUpperCase());

  return { ok: false, numeric: ERR.UNKNOWNERROR, params: [command, "Could not process the request"] };
}

// An op that throws (a kind this code doesn't know yet during a deploy, or a broken invariant) still answers its
// requester, so the session's command finishes with 400 instead of waiting on a reply that never comes.
export function applyOrFail(ctx: OpContext, request: OpRequest): Applied {
  try {
    return applyOp(ctx, request);
  } catch (error) {
    const { op } = request;

    log("op_failed", { channel: ctx.folded, sid: request.sid, op: op.kind, error: String(error) });

    return { items: [], reply: failedReply(op) };
  }
}

export type LinkRead = { readonly ok: true; readonly frame: LinkFrame } | { readonly ok: false; readonly answer: ChannelFrame | null };

// A relay's op frame, or the 400 that answers one this code can't read (an op kind from a newer relay, a wrong
// shape). A frame without even an id has nothing to answer.
export function readLinkFrame(data: string | ArrayBuffer, channel: string): LinkRead {
  const frame = decodeJson(LinkFrameLabelSchema, data, Invalid.Frame, { channel });

  if (frame === null) return { ok: false, answer: null };

  if (valid(LinkFrameSchema, frame, Invalid.Frame, { channel, sid: frame.sid ?? "", op: frame.op.kind })) return { ok: true, frame };

  return { ok: false, answer: { t: FrameType.Reply, id: frame.id, reply: failedReply(frame.op) } };
}
