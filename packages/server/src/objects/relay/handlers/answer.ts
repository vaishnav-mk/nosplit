import { decodeJson, Invalid, valid } from "../../../shared/decode.ts";
import { log } from "../../../shared/log.ts";
import { FrameType, RequestLabelSchema, SessionFrameSchema, type RelayFrame, type RequestKind } from "../../../wire/frames.ts";
import { HANDLERS, type Handler, type RelayCore } from "./handlers.ts";

// Requests slower than this are logged with their kind, to find round trips worth cutting.
const SLOW_REQUEST_MS = 500;

// One session request, as the JSON the session sent. A kind this code doesn't know (a newer session that didn't bump
// WIRE_VERSION), a body of the wrong shape and a handler that throws, broken invariants included, are logged and
// answered with a fail frame: the client gets 263. Null when there is no request id to answer.
export async function answer(core: RelayCore, sid: string, data: string | ArrayBuffer): Promise<RelayFrame | null> {
  const fields = { sid, relay: core.name };
  const frame = decodeJson(RequestLabelSchema, data, Invalid.Frame, fields);

  if (frame === null) return null;

  try {
    if (!valid(SessionFrameSchema, frame, Invalid.Frame, { ...fields, kind: frame.kind })) throw new Error(`unreadable ${frame.kind} request`);

    // SAFETY: HANDLERS maps every kind to the handler for exactly that kind's body.
    const handler = HANDLERS[frame.kind] as Handler<RequestKind>;
    const started = Date.now();
    const body = await handler(core, sid, frame.body);
    const ms = Date.now() - started;

    if (ms >= SLOW_REQUEST_MS) log("request_slow", { ...fields, kind: frame.kind, ms });

    return { t: FrameType.Reply, id: frame.id, body };
  } catch (error) {
    log("request_failed", { ...fields, kind: frame.kind, error: String(error) });

    return { t: FrameType.Fail, id: frame.id, error: String(error) };
  }
}
