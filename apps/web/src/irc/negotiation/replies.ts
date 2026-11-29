import { format, formatCtcp, message, parseCtcp, parseSource, type Message } from "@nosplit/protocol";
import { match } from "ts-pattern";
import { isChannel } from "../state/state.ts";
import { Status, type ClientState } from "../state/types.ts";
import { plainPayload, type SaslCredentials } from "./sasl.ts";

const CTCP = new Map([
  ["VERSION", () => "nosplit web"],
  ["TIME", () => new Date().toUTCString()],
  ["CLIENTINFO", () => "ACTION CLIENTINFO PING TIME VERSION"],
]);

/** Lines the client sends on its own in answer to one server line: PONG, SASL PLAIN, nick retry, CTCP replies. */
export function autoReplies(state: ClientState, msg: Message, sasl: SaslCredentials | null): readonly string[] {
  const [first = "", second = ""] = msg.params;

  return match(msg.command)
    .with("PING", () => [format(message("PONG", msg.params))])
    .with("AUTHENTICATE", () => (first === "+" && sasl ? plainPayload(sasl) : []))
    // Only before 001: afterwards a taken nick is the user's to resolve.
    .with("433", () => (state.status === Status.Connected ? [] : [format(message("NICK", [`${(second || state.nick).slice(0, 28)}_`]))]))
    .with("PRIVMSG", () => {
      const ctcp = parseCtcp(second);
      const from = parseSource(msg.source ?? "")?.nick;

      if (!ctcp || !from || isChannel(state, first)) return [];
      const text = ctcp.command === "PING" ? ctcp.text : CTCP.get(ctcp.command)?.();

      return text === undefined ? [] : [format(message("NOTICE", [from, formatCtcp({ command: ctcp.command, text })]))];
    })
    .otherwise(() => []);
}
