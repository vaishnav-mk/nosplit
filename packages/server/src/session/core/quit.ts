import { message } from "@nosplit/protocol";

import { log } from "../../shared/log.ts";
import type { Transport } from "../../transport/types.ts";
import { EventKind } from "../../wire/events.ts";
import type { Uplink } from "../uplink/uplink.ts";
import type { Context } from "./context.ts";
import { Step } from "./state.ts";

// What leaving needs beyond the handler context: the relay link to tell and the client socket to close.
export interface Exits {
  readonly uplink: Uplink;
  readonly transport: Transport;
}

// Echo the QUIT and tell the channels before closing, so peers see it before the socket drops.
export async function leave(ctx: Context, exits: Exits, reason: string): Promise<void> {
  const { state } = ctx;

  if (state.step === Step.Closing) return;

  const user = state.registered ? state.user : null;

  state.step = Step.Closing;
  log("quit", { sid: state.sid, nick: state.nick, reason });

  if (user !== null) ctx.deliver({ kind: EventKind.Quit, id: `quit:${state.sid}`, at: Date.now(), sid: state.sid, from: user, reason });

  await exits.uplink.quit(reason);
  // Ergo's form: the reason alone ("Quit: bye", "Excess Flood").
  ctx.send(message("ERROR", [reason]));
  exits.transport.close(reason);
}
