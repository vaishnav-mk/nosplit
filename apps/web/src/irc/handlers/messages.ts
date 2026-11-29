import { parseCtcp, parseSource, type Message } from "@nosplit/protocol";
import { addActive, addTo, findWindow, idOf, isChannel, isHighlight, sameNick, STATUS_ID } from "../state/state.ts";
import { LineKind, Status, type ClientState, type SpokenData } from "../state/types.ts";

/** A nick's highest membership prefix in a channel, "" outside one. */
export function prefixOf(state: ClientState, channel: string, nick: string): string {
  return findWindow(state, idOf(state, channel))?.members.get(idOf(state, nick))?.prefixes.charAt(0) ?? "";
}

/** The line for a PRIVMSG or NOTICE, or null for a CTCP request or reply other than ACTION. */
export function spokenLine(state: ClientState, msg: Message): SpokenData | null {
  const [target = "", text = ""] = msg.params;
  const source = parseSource(msg.source ?? "");
  const nick = source?.nick ?? msg.source ?? "";
  const self = source !== null && sameNick(state, nick, state.nick);
  const ctcp = parseCtcp(text);

  if (ctcp && ctcp.command !== "ACTION") return null;
  const channel = isChannel(state, target);

  return {
    kind: ctcp ? LineKind.Action : msg.command === "NOTICE" ? LineKind.Notice : LineKind.Message,
    nick,
    prefix: channel ? prefixOf(state, target, nick) : "",
    text: ctcp ? ctcp.text : text,
    self,
    highlight: source !== null && !self && (!channel || isHighlight(state.nick, ctcp ? ctcp.text : text)),
    msgid: msg.tags.get("msgid") ?? "",
  };
}

/** PRIVMSG and NOTICE. */
export function handleMessage(state: ClientState, msg: Message, time: number): ClientState {
  const target = msg.params[0] ?? "";
  const line = spokenLine(state, msg);
  const notice = msg.command === "NOTICE";

  if (!line) {
    const ctcp = parseCtcp(msg.params[1] ?? "");
    const nick = parseSource(msg.source ?? "")?.nick ?? "";

    if (notice || !ctcp || sameNick(state, nick, state.nick)) return state;

    return addTo(state, "", { kind: LineKind.Info, text: `CTCP ${ctcp.command} request from ${nick}` }, time);
  }

  if (!parseSource(msg.source ?? "") || (notice && state.status !== Status.Connected)) return addTo(state, "", { ...line, highlight: false }, time);

  if (isChannel(state, target)) return addTo(state, target, line, time);

  const peer = line.self ? target : line.nick;

  if (notice && !findWindow(state, idOf(state, peer))) {
    return state.active === STATUS_ID ? addTo(state, "", line, time) : addActive(state, line, time);
  }

  return addTo(state, peer, line, time);
}
