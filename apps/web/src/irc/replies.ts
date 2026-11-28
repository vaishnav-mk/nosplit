import { format, formatCtcp, message, parseCtcp, parseSource, type Message } from "@nosplit/protocol";
import { plainPayload, type SaslCredentials } from "./sasl.ts";
import { isChannel } from "./state.ts";
import type { ClientState } from "./types.ts";

const CTCP = new Map([
  ["VERSION", () => "nosplit web"],
  ["TIME", () => new Date().toUTCString()],
  ["CLIENTINFO", () => "ACTION CLIENTINFO PING TIME VERSION"],
]);

/** Lines the client sends on its own in answer to one server line: PONG, SASL PLAIN, nick retry, CTCP replies. */
export function autoReplies(state: ClientState, msg: Message, sasl: SaslCredentials | null): readonly string[] {
  const [first = "", second = ""] = msg.params;

  switch (msg.command) {
    case "PING":
      return [format(message("PONG", msg.params))];
    case "AUTHENTICATE":
      return first === "+" && sasl ? plainPayload(sasl) : [];
    case "433":
      // Only before 001: afterwards a taken nick is the user's to resolve.
      return state.status === "connected" ? [] : [format(message("NICK", [`${(second || state.nick).slice(0, 28)}_`]))];
    case "PRIVMSG": {
      const ctcp = parseCtcp(second);
      const from = parseSource(msg.source ?? "")?.nick;

      if (!ctcp || !from || isChannel(state, first)) return [];
      const text = ctcp.command === "PING" ? ctcp.text : CTCP.get(ctcp.command)?.();

      return text === undefined ? [] : [format(message("NOTICE", [from, formatCtcp({ command: ctcp.command, text })]))];
    }
  }

  return [];
}
