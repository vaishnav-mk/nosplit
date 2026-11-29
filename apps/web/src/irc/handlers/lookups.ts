import type { Message } from "@nosplit/protocol";
import { match } from "ts-pattern";
import { idOf } from "../state/state.ts";
import { Presence, type ClientState } from "../state/types.ts";
import { foldWhois, quietWhois, WHOIS_NUMERICS } from "./whois.ts";

/** A reply folded into state, and whether the GUI asked for it (no irssi line). */
export interface Folded {
  readonly state: ClientState;
  readonly quiet: boolean;
}

/** The GUI asks for LIST: replies collect into state without status lines. */
export function startList(state: ClientState): ClientState {
  return { ...state, list: { entries: [], loading: true, quiet: true } };
}

function watch(state: ClientState, targets: string, presence: Presence): ClientState {
  const monitor = new Map(state.monitor);

  for (const target of targets.split(",")) {
    const nick = target.split("!")[0] ?? "";

    if (nick !== "") monitor.set(idOf(state, nick), { nick, presence });
  }

  return { ...state, monitor };
}

/** Folds WHOIS, LIST (321-323) and MONITOR (730-734) replies into state; null for other numerics. */
export function foldLookup(state: ClientState, msg: Message): Folded | null {
  const [, a = "", b = "", c = ""] = msg.params;
  const { list } = state;

  if (WHOIS_NUMERICS.has(msg.command)) return { state: foldWhois(state, msg), quiet: quietWhois(state, msg) };

  return match(msg.command)
    .with("321", () => ({ state: { ...state, list: { ...list, entries: [], loading: true } }, quiet: list.quiet }))
    .with("322", () => {
      // shortcut: copies the list per entry, O(n^2); fine for a few thousand channels, batch at 323 if LIST gets bigger.
      const entries = [...(list.loading ? list.entries : []), { name: a, users: Number(b) || 0, topic: c }];

      return { state: { ...state, list: { ...list, entries, loading: true } }, quiet: list.quiet };
    })
    .with("323", () => ({ state: { ...state, list: { ...list, loading: false, quiet: false } }, quiet: list.quiet }))
    // Presence shows in the buddy list; a status line per buddy on every connect would be noise.
    .with("730", () => ({ state: watch(state, a, Presence.Online), quiet: true }))
    .with("731", () => ({ state: watch(state, a, Presence.Offline), quiet: true }))
    .with("734", () => ({ state: watch(state, b, Presence.Full), quiet: false }))
    .otherwise(() => null);
}
