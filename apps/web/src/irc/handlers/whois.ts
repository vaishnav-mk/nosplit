import type { Message } from "@nosplit/protocol";
import { match } from "ts-pattern";
import { idOf } from "../state/state.ts";
import type { ClientState, Whois } from "../state/types.ts";

export const WHOIS_NUMERICS = new Set(["276", "301", "311", "312", "313", "317", "318", "319", "330", "338", "401", "671"]);

export function emptyWhois(nick: string, quiet: boolean): Whois {
  return {
    nick,
    user: "",
    host: "",
    realname: "",
    server: "",
    serverInfo: "",
    operator: "",
    account: "",
    channels: [],
    idle: null,
    signon: null,
    secure: false,
    away: "",
    certfp: "",
    actually: "",
    error: "",
    done: false,
    quiet,
  };
}

/** The GUI asks for a WHOIS: a fresh, quiet record the replies fill in. */
export function startWhois(state: ClientState, nick: string): ClientState {
  return { ...state, whois: new Map(state.whois).set(idOf(state, nick), emptyWhois(nick, true)) };
}

/** Whether a WHOIS reply belongs to a quiet request still in flight, so its irssi line is skipped. */
export function quietWhois(state: ClientState, msg: Message): boolean {
  const record = state.whois.get(idOf(state, msg.params[1] ?? ""));

  return record !== undefined && record.quiet && !record.done;
}

const number = (value: string | undefined) => (value === undefined || value === "" || Number.isNaN(Number(value)) ? null : Number(value));

/** Folds one WHOIS numeric (see WHOIS_NUMERICS) into the record for its nick. */
export function foldWhois(state: ClientState, msg: Message): ClientState {
  const [, nick = "", a = "", b = ""] = msg.params;
  const last = msg.params.at(-1) ?? "";
  const key = idOf(state, nick);
  const before = state.whois.get(key);

  // 301 and 401 also answer a PRIVMSG: 301 updates a record we have, 401 only fails a WHOIS in flight.
  if (msg.command === "301" && !before) return state;

  if (msg.command === "401" && (!before || before.done)) return state;
  const base = before && (!before.done || msg.command === "301") ? before : emptyWhois(nick, false);

  const record = match(msg.command)
    .with("311", () => ({ ...base, nick, user: a, host: b, realname: last }))
    .with("312", () => ({ ...base, server: a, serverInfo: b }))
    .with("313", () => ({ ...base, operator: last }))
    .with("317", () => ({ ...base, idle: number(a), signon: msg.params.length > 4 ? number(b) : null }))
    .with("318", () => ({ ...base, done: true }))
    .with("319", () => ({ ...base, channels: [...base.channels, ...last.split(" ").filter((c) => c !== "")] }))
    .with("330", () => ({ ...base, account: a }))
    .with("671", () => ({ ...base, secure: true }))
    .with("301", () => ({ ...base, away: last }))
    .with("276", () => ({ ...base, certfp: last.split(" ").at(-1) ?? "" }))
    .with("338", () => ({ ...base, actually: msg.params.slice(2, -1).join(" ") }))
    .with("401", () => ({ ...base, error: last }))
    .otherwise(() => base);

  return { ...state, whois: new Map(state.whois).set(key, record) };
}
