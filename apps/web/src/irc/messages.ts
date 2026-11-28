import { parseCtcp, parseSource, type Message } from "@nosplit/protocol";
import { addActive, addTo, findWindow, idOf, isChannel, isHighlight, sameNick, STATUS_ID } from "./state.ts";
import type { ClientState, LineData } from "./types.ts";

function prefixOf(state: ClientState, channel: string, nick: string): string {
  return findWindow(state, idOf(state, channel))?.members.get(idOf(state, nick))?.prefixes.charAt(0) ?? "";
}

/** PRIVMSG and NOTICE. */
export function handleMessage(state: ClientState, msg: Message, time: number): ClientState {
  const [target = "", text = ""] = msg.params;
  const source = parseSource(msg.source ?? "");
  const nick = source?.nick ?? msg.source ?? "";
  const self = source !== null && sameNick(state, nick, state.nick);
  const notice = msg.command === "NOTICE";
  const ctcp = parseCtcp(text);

  if (ctcp && ctcp.command !== "ACTION") {
    if (notice || self) return state;

    return addTo(state, "", { kind: "info", text: `CTCP ${ctcp.command} request from ${nick}` }, time);
  }

  const kind = ctcp ? "action" : notice ? "notice" : "message";
  const body = ctcp ? ctcp.text : text;

  if (!source || (notice && state.status !== "connected")) {
    return addTo(state, "", { kind: "notice", nick, prefix: "", text: body, self: false, highlight: false }, time);
  }

  const channel = isChannel(state, target);

  const line: LineData = {
    kind,
    nick,
    prefix: channel ? prefixOf(state, target, nick) : "",
    text: body,
    self,
    highlight: !self && (!channel || isHighlight(state.nick, body)),
  };

  if (channel) return addTo(state, target, line, time);

  const peer = self ? target : nick;

  if (notice && !findWindow(state, idOf(state, peer))) {
    return state.active === STATUS_ID ? addTo(state, "", line, time) : addActive(state, line, time);
  }

  return addTo(state, peer, line, time);
}
