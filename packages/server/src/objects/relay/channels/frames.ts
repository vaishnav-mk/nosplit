import * as v from "valibot";

import { Invalid, valid } from "../../../shared/decode.ts";
import type { LogFields } from "../../../shared/log.ts";
import { SequencedSchema } from "../../../wire/events.ts";
import { ChannelFrameSchema, type ChannelFrame, type FrameLabel } from "../../../wire/frames.ts";

const ReplayHolderSchema = v.object({ reply: v.object({ replay: v.array(v.unknown()) }) });

// A frame from a channel link, checked; null (logged) when this code can't read it: an event kind from a newer
// channel, a wrong shape. An attach reply keeps the replayed events it can read, so one of a newer kind drops alone.
export function readChannelFrame(frame: FrameLabel, fields: LogFields): ChannelFrame | null {
  if (v.is(ReplayHolderSchema, frame)) frame.reply.replay = frame.reply.replay.filter((item) => valid(SequencedSchema, item, Invalid.Frame, fields));

  return valid(ChannelFrameSchema, frame, Invalid.Frame, fields) ? frame : null;
}
