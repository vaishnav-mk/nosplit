import { ERR } from "@nosplit/protocol";
import { match } from "ts-pattern";

import { log } from "../../../shared/log.ts";
import { OpKind, type ChannelOp, type OpRejected, type OpRequest } from "../../../wire/ops.ts";
import { applyOp, type Applied } from "./index.ts";
import type { OpContext } from "./types.ts";

// 400 for an op that couldn't be processed. The kind may be one this code doesn't know, so it isn't matched exhaustively.
export function failedReply(op: ChannelOp): OpRejected {
  const command = match(op)
    .with({ kind: OpKind.Message }, ({ command: chat }) => chat)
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
