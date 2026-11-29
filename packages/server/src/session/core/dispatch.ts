import { ERR, parse, RPL } from "@nosplit/protocol";

import { log } from "../../shared/log.ts";
import { admit, tooLong } from "../input/admit.ts";
import { oddCommand, type Outbox } from "../output/labels.ts";
import type { Context } from "./context.ts";
import { Step } from "./state.ts";

// One client line: parse it, check it can run, run it. A command whose request fails still gets an answer.
export async function dispatch(ctx: Context, outbox: Outbox, line: string): Promise<void> {
  // accounts: a KILL quits from the event handler; lines already queued behind it get no replies.
  if (ctx.state.step === Step.Closing) return;

  if (tooLong(line)) {
    ctx.numeric(ERR.INPUTTOOLONG, "Input line was too long");

    return;
  }

  // NUL can't be relayed in a line; drop the line rather than let it reach other clients.
  const parsed = line.includes("\0") ? null : (parse(line) ?? oddCommand(line));

  if (parsed === null) return;

  outbox.begin(ctx.view, parsed.tags);

  const command = admit(ctx, line, parsed);

  if (command === null) return;

  try {
    await command.handle(ctx, parsed);
  } catch (error) {
    log("command_failed", { sid: ctx.state.sid, command: parsed.command, error: String(error) });
    // scale: a relay request timed out or its link dropped; the command did nothing, so say so.
    ctx.numeric(RPL.TRYAGAIN, parsed.command, "Please wait a while and try again.");
  }
}
