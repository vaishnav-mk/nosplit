import { ERR } from "@nosplit/protocol";

import { log } from "../../../shared/log.ts";
import { OpKind, type OpRequest } from "../../../wire/ops.ts";
import { applyOp, type Applied } from "./index.ts";
import type { OpContext } from "./types.ts";

// An op that throws (a kind this code doesn't know yet during a deploy, or a bug) still answers its requester,
// so the session's command finishes with 400 instead of waiting on a reply that never comes.
export function applyOrFail(ctx: OpContext, request: OpRequest): Applied {
  try {
    return applyOp(ctx, request);
  } catch (error) {
    const { op } = request;

    log("op_failed", { channel: ctx.folded, sid: request.sid, op: op.kind, error: String(error) });

    const command = op.kind === OpKind.Message ? op.command : op.kind.toUpperCase();

    return { items: [], reply: { ok: false, numeric: ERR.UNKNOWNERROR, params: [command, "Could not process the request"] } };
  }
}
