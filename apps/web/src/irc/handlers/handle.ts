import type { Message } from "@nosplit/protocol";
import { match } from "ts-pattern";
import { addTo, findWindow } from "../state/state.ts";
import { LineKind, type ClientState } from "../state/types.ts";
import { handleAway, handleJoin, handleKick, handleNick, handlePart, handleQuit, handleTopic } from "./membership.ts";
import { handleMessage } from "./messages.ts";
import { handleMode } from "./modes.ts";
import { foldLookup } from "./lookups.ts";
import { handleNumeric } from "./numerics.ts";

/** server-time when the server sent it, else now. */
export function timeOf(msg: Message, now: number): number {
  const parsed = Date.parse(msg.tags.get("time") ?? "");

  return Number.isNaN(parsed) ? now : parsed;
}

/** Folds one server message into the client state. */
export function handle(state: ClientState, msg: Message, now: number): ClientState {
  const time = timeOf(msg, now);

  return match(msg.command)
    .with("PRIVMSG", "NOTICE", () => handleMessage(state, msg, time))
    .with("JOIN", () => handleJoin(state, msg, time))
    .with("PART", () => handlePart(state, msg, time))
    .with("KICK", () => handleKick(state, msg, time))
    .with("QUIT", () => handleQuit(state, msg, time))
    .with("NICK", () => handleNick(state, msg, time))
    .with("AWAY", () => handleAway(state, msg))
    .with("TOPIC", () => handleTopic(state, msg, time))
    .with("MODE", () => handleMode(state, msg.params, msg.source ?? "", time))
    .with("ERROR", () => addTo(state, "", { kind: LineKind.Error, text: msg.params[0] ?? "Closing link" }, time))
    .with("CAP", "ACK", "AUTHENTICATE", "PING", "PONG", "BATCH", "CHGHOST", "ACCOUNT", "SETNAME", () => state)
    .with("FAIL", "WARN", "NOTE", (command) => addTo(state, "", { kind: command === "FAIL" ? LineKind.Error : LineKind.Info, text: msg.params.at(-1) ?? "" }, time))
    .when((command) => /^\d{3}$/.test(command), () => {
      const folded = foldLookup(state, msg);

      return folded?.quiet ? folded.state : handleNumeric(folded?.state ?? state, msg, time);
    })
    .otherwise(() => addTo(state, "", { kind: LineKind.Info, text: `${msg.command} ${msg.params.join(" ")}` }, time));
}

/** `handle` for a reply to a labeled request: its "active window" output goes to the window that asked. */
export function handleFor(state: ClientState, msg: Message, window: string | undefined, now: number): ClientState {
  const routed = window !== undefined && window !== state.active && findWindow(state, window) !== undefined;
  const next = handle(routed ? { ...state, active: window } : state, msg, now);

  return routed && next.active === window ? { ...next, active: state.active } : next;
}
