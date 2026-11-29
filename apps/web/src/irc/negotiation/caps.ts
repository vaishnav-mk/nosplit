import type { Message } from "@nosplit/protocol";
import { match } from "ts-pattern";

export const Cap = {
  ServerTime: "server-time",
  MessageTags: "message-tags",
  EchoMessage: "echo-message",
  MultiPrefix: "multi-prefix",
  AwayNotify: "away-notify",
  ExtendedJoin: "extended-join",
  UserhostInNames: "userhost-in-names",
  Batch: "batch",
  CapNotify: "cap-notify",
  LabeledResponse: "labeled-response",
  Chathistory: "draft/chathistory",
  Sasl: "sasl",
} as const;

export type Cap = (typeof Cap)[keyof typeof Cap];

export const CapSubcommand = { Ls: "LS", New: "NEW", Ack: "ACK", Nak: "NAK", Del: "DEL" } as const;

export type CapSubcommand = (typeof CapSubcommand)[keyof typeof CapSubcommand];

export const WANTED_CAPS: readonly Cap[] = [
  Cap.ServerTime,
  Cap.MessageTags,
  Cap.EchoMessage,
  Cap.MultiPrefix,
  Cap.AwayNotify,
  Cap.ExtendedJoin,
  Cap.UserhostInNames,
  Cap.Batch,
  Cap.CapNotify,
  Cap.LabeledResponse,
  Cap.Chathistory,
];

export interface CapState {
  /** Caps offered so far in a multi-line CAP LS. */
  readonly offered: readonly string[];
  readonly enabled: ReadonlySet<string>;
  /** Registration waits for CAP END until our REQ (and SASL, if any) is answered. */
  readonly negotiating: boolean;
  /** We have credentials, so request sasl when the server offers PLAIN. */
  readonly sasl: boolean;
}

export interface CapStep {
  readonly state: CapState;
  readonly send: readonly string[];
}

export const initialCaps: CapState = { offered: [], enabled: new Set(), negotiating: true, sasl: false };

export interface CapList {
  /** True for a non-final line of a multi-line LS or LIST. */
  readonly more: boolean;
  /** `name` or `name=value` entries. */
  readonly caps: readonly string[];
}

export function capList(msg: Message): CapList {
  const more = msg.params[2] === "*";

  return { more, caps: (msg.params[more ? 3 : 2] ?? "").split(" ").filter((cap) => cap !== "") };
}

/** Whether an offered `sasl` or `sasl=MECHS` entry allows PLAIN. */
export function offersPlain(offered: readonly string[]): boolean {
  return offered.some((cap) => cap === Cap.Sasl || (cap.startsWith("sasl=") && cap.slice(5).split(",").includes("PLAIN")));
}

function request(state: CapState, offered: readonly string[]): CapStep {
  const names = new Set(offered.map((cap) => cap.split("=")[0] ?? cap));
  const wanted = WANTED_CAPS.filter((cap) => names.has(cap) && !state.enabled.has(cap));

  if (state.sasl && state.negotiating && offersPlain(offered)) wanted.push(Cap.Sasl);

  if (wanted.length > 0) return { state, send: [`CAP REQ :${wanted.join(" ")}`] };

  return endNegotiation(state);
}

export function endNegotiation(state: CapState): CapStep {
  return state.negotiating ? { state: { ...state, negotiating: false }, send: ["CAP END"] } : { state, send: [] };
}

/** Advances CAP negotiation by one CAP message from the server. */
export function capStep(state: CapState, msg: Message): CapStep {
  const sub = (msg.params[1] ?? "").toUpperCase();
  const { more, caps: list } = capList(msg);

  return match(sub)
    .with(CapSubcommand.Ls, () => {
      const offered = [...state.offered, ...list];

      return more ? { state: { ...state, offered }, send: [] } : request({ ...state, offered: [] }, offered);
    })
    .with(CapSubcommand.New, () => request(state, list))
    .with(CapSubcommand.Ack, CapSubcommand.Del, (verb) => {
      const enabled = new Set(state.enabled);

      for (const cap of list) {
        if (verb === CapSubcommand.Del || cap.startsWith("-")) enabled.delete(cap.replace(/^-/, ""));
        else enabled.add(cap);
      }

      const next = { ...state, enabled };

      // CAP END waits for the SASL exchange, which the client finishes with endNegotiation.
      if (verb === CapSubcommand.Ack && state.negotiating && list.includes(Cap.Sasl)) return { state: next, send: ["AUTHENTICATE PLAIN"] };

      return verb === CapSubcommand.Ack ? endNegotiation(next) : { state: next, send: [] };
    })
    .with(CapSubcommand.Nak, () => endNegotiation(state))
    .otherwise(() => ({ state, send: [] }));
}
