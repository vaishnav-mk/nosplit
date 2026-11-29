import type { Message } from "@nosplit/protocol";

import type { Context } from "../session/core/context.ts";

export interface Command {
  readonly name: string;
  // Fewer params than this gets 461 ERR_NEEDMOREPARAMS before handle runs.
  readonly min: number;
  // Before registration these get 451 ERR_NOTREGISTERED.
  readonly registered: boolean;
  handle(ctx: Context, message: Message): void | Promise<void>;
}
