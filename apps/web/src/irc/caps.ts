import type { Message } from "@nosplit/protocol";

export const WANTED_CAPS = [
  "server-time",
  "message-tags",
  "echo-message",
  "multi-prefix",
  "away-notify",
  "extended-join",
  "userhost-in-names",
  "batch",
  "cap-notify",
];

export interface CapState {
  /** Caps offered so far in a multi-line CAP LS. */
  readonly offered: readonly string[];
  readonly enabled: ReadonlySet<string>;
  /** Registration waits for CAP END until our REQ is answered. */
  readonly negotiating: boolean;
}

export interface CapStep {
  readonly state: CapState;
  readonly send: readonly string[];
}

export const initialCaps: CapState = { offered: [], enabled: new Set(), negotiating: true };

function request(state: CapState, offered: readonly string[]): CapStep {
  const names = new Set(offered.map((cap) => cap.split("=")[0] ?? cap));
  const wanted = WANTED_CAPS.filter((cap) => names.has(cap) && !state.enabled.has(cap));

  if (wanted.length > 0) return { state, send: [`CAP REQ :${wanted.join(" ")}`] };

  return state.negotiating ? { state: { ...state, negotiating: false }, send: ["CAP END"] } : { state, send: [] };
}

/** Advances CAP negotiation by one CAP message from the server. */
export function capStep(state: CapState, msg: Message): CapStep {
  const sub = (msg.params[1] ?? "").toUpperCase();
  const more = msg.params[2] === "*";
  const list = (msg.params[more ? 3 : 2] ?? "").split(" ").filter((cap) => cap !== "");

  if (sub === "LS") {
    const offered = [...state.offered, ...list];

    return more ? { state: { ...state, offered }, send: [] } : request({ ...state, offered: [] }, offered);
  }

  if (sub === "NEW") return request(state, list);

  if (sub === "ACK" || sub === "DEL") {
    const enabled = new Set(state.enabled);

    for (const cap of list) {
      if (sub === "DEL" || cap.startsWith("-")) enabled.delete(cap.replace(/^-/, ""));
      else enabled.add(cap);
    }

    const next = { ...state, enabled };

    if (sub === "ACK" && state.negotiating) return { state: { ...next, negotiating: false }, send: ["CAP END"] };

    return { state: next, send: [] };
  }

  if (sub === "NAK" && state.negotiating) return { state: { ...state, negotiating: false }, send: ["CAP END"] };

  return { state, send: [] };
}
