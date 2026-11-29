import { defined } from "@nosplit/protocol";

import type { Sequenced } from "../../../wire/events.ts";
import type { ChannelOp, OpReply, OpRequest } from "../../../wire/ops.ts";
import { history } from "./content/history.ts";
import { message } from "./content/message.ts";
import { mode } from "./content/mode.ts";
import { topic } from "./content/topic.ts";
import { account } from "./identity/account.ts";
import { away } from "./identity/away.ts";
import { nick } from "./identity/nick.ts";
import { setname } from "./identity/setname.ts";
import { attach } from "./members/attach.ts";
import { invite } from "./members/invite.ts";
import { join } from "./members/join.ts";
import { kick } from "./members/kick.ts";
import { part } from "./members/part.ts";
import { quit } from "./members/quit.ts";
import type { OpContext, OpHandler, OpHandlers } from "./types.ts";

// One file per op. Add the op to ChannelOp in wire/ops.ts and its handler here.
export const OPS: OpHandlers = { account, attach, away, history, invite, join, kick, message, mode, nick, part, quit, setname, topic };

export interface Applied {
  readonly items: readonly Sequenced[];
  readonly reply: OpReply;
}

export function applyOp(ctx: OpContext, request: OpRequest): Applied {
  // SAFETY: OPS maps every kind to the handler for exactly that kind's op. A newer relay's unknown kind throws here.
  const handler = defined(OPS[request.op.kind], `unknown op kind ${request.op.kind}`) as OpHandler<ChannelOp>;
  const { events, reply } = handler.apply(ctx, request);
  const items = events.map((event) => ({ seq: ctx.store.append(event), event }));

  if (ctx.store.count() === 0) ctx.store.reset();

  return { items, reply };
}
