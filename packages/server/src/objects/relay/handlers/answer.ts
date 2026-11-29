import { defined } from "@nosplit/protocol";

import { log } from "../../../shared/log.ts";
import { FrameType, type RelayFrame, type RequestKind, type SessionFrame } from "../../../wire/frames.ts";
import { HANDLERS, type Handler, type RelayCore } from "./handlers.ts";

// Requests slower than this are logged with their kind, to find round trips worth cutting.
const SLOW_REQUEST_MS = 500;

// One session request. A kind this code doesn't know (a newer session that didn't bump WIRE_VERSION) and a handler
// that throws, broken invariants included, are logged and answered with a fail frame: the client gets 263.
export async function answer(core: RelayCore, sid: string, frame: SessionFrame): Promise<RelayFrame> {
  try {
    // SAFETY: HANDLERS maps every kind to the handler for exactly that kind's body.
    const handler = defined(HANDLERS[frame.kind], `unknown request kind ${frame.kind}`) as Handler<RequestKind>;
    const started = Date.now();
    const body = await handler(core, sid, frame.body);
    const ms = Date.now() - started;

    if (ms >= SLOW_REQUEST_MS) log("request_slow", { sid, relay: core.name, kind: frame.kind, ms });

    return { t: FrameType.Reply, id: frame.id, body };
  } catch (error) {
    log("request_failed", { sid, relay: core.name, kind: frame.kind, error: String(error) });

    return { t: FrameType.Fail, id: frame.id, error: String(error) };
  }
}
