import type { Message } from "@nosplit/protocol";
import { addTo } from "../state/state.ts";
import { LineKind, type ClientState } from "../state/types.ts";
import { handleAway, handleJoin, handleKick, handleNick, handlePart, handleQuit, handleTopic } from "./membership.ts";
import { handleMessage } from "./messages.ts";
import { handleMode } from "./modes.ts";
import { handleNumeric } from "./numerics.ts";

/** server-time when the server sent it, else now. */
export function timeOf(msg: Message, now: number): number {
  const parsed = Date.parse(msg.tags.get("time") ?? "");

  return Number.isNaN(parsed) ? now : parsed;
}

/** Folds one server message into the client state. */
export function handle(state: ClientState, msg: Message, now: number): ClientState {
  const time = timeOf(msg, now);

  switch (msg.command) {
    case "PRIVMSG":
    case "NOTICE":
      return handleMessage(state, msg, time);
    case "JOIN":
      return handleJoin(state, msg, time);
    case "PART":
      return handlePart(state, msg, time);
    case "KICK":
      return handleKick(state, msg, time);
    case "QUIT":
      return handleQuit(state, msg, time);
    case "NICK":
      return handleNick(state, msg, time);
    case "AWAY":
      return handleAway(state, msg);
    case "TOPIC":
      return handleTopic(state, msg, time);
    case "MODE":
      return handleMode(state, msg.params, msg.source ?? "", time);
    case "ERROR":
      return addTo(state, "", { kind: LineKind.Error, text: msg.params[0] ?? "Closing link" }, time);
    case "CAP":
    case "ACK":
    case "AUTHENTICATE":
    case "PING":
    case "PONG":
    case "BATCH":
    case "CHGHOST":
    case "ACCOUNT":
    case "SETNAME":
      return state;
    case "FAIL":
    case "WARN":
    case "NOTE":
      return addTo(state, "", { kind: msg.command === "FAIL" ? LineKind.Error : LineKind.Info, text: msg.params.at(-1) ?? "" }, time);
  }

  if (/^\d{3}$/.test(msg.command)) return handleNumeric(state, msg, time);

  return addTo(state, "", { kind: LineKind.Info, text: `${msg.command} ${msg.params.join(" ")}` }, time);
}
