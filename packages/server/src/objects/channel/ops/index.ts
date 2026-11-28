import type { Sequenced } from "../../../wire/events.ts";
import type { ChannelOp, OpReply, OpRequest } from "../../../wire/ops.ts";
import { account } from "./account.ts";
import { attach } from "./attach.ts";
import { away } from "./away.ts";
import { history } from "./history.ts";
import { invite } from "./invite.ts";
import { join } from "./join.ts";
import { kick } from "./kick.ts";
import { message } from "./message.ts";
import { mode } from "./mode.ts";
import { nick } from "./nick.ts";
import { part } from "./part.ts";
import { quit } from "./quit.ts";
import { setname } from "./setname.ts";
import { topic } from "./topic.ts";
import type { OpContext, OpHandler, OpHandlers } from "./types.ts";

// One file per op. Add the op to ChannelOp in wire/ops.ts and its handler here.
export const OPS: OpHandlers = { account, attach, away, history, invite, join, kick, message, mode, nick, part, quit, setname, topic };

export interface Applied {
  readonly items: readonly Sequenced[];
  readonly reply: OpReply;
}

export function applyOp(ctx: OpContext, request: OpRequest): Applied {
  // SAFETY: OPS maps every kind to the handler for exactly that kind's op.
  const handler = OPS[request.op.kind] as OpHandler<ChannelOp>;
  const { events, reply } = handler.apply(ctx, request);
  const items = events.map((event) => ({ seq: ctx.store.append(event), event }));

  if (ctx.store.count() === 0) ctx.store.reset();

  return { items, reply };
}
