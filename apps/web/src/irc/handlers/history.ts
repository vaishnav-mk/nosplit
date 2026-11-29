import { format, message, type Message } from "@nosplit/protocol";
import { findWindow, idOf, isSpoken, updateWindow } from "../state/state.ts";
import { HistoryStatus, WindowKind, type ClientState, type Line } from "../state/types.ts";
import { timeOf } from "./handle.ts";
import { spokenLine } from "./messages.ts";

export const HISTORY_PAGE = 50;

export function setHistory(state: ClientState, id: string, history: HistoryStatus): ClientState {
  return updateWindow(state, id, (w) => ({ ...w, history }));
}

/** CHATHISTORY LATEST on join (dedupe covers overlap on rejoin). */
export function latestRequest(target: string): string {
  return format(message("CHATHISTORY", ["LATEST", target, "*", String(HISTORY_PAGE)]));
}

/** CHATHISTORY BEFORE the oldest line we hold, by msgid when we have one, else by time. */
export function beforeRequest(state: ClientState, id: string): string | null {
  const w = findWindow(state, id);
  const oldest = w?.lines[0];

  if (!w || w.kind === WindowKind.Status || !oldest) return null;
  const msgid = w.lines.flatMap((line) => (isSpoken(line) && line.msgid !== "" ? [line.msgid] : []))[0];
  const ref = msgid ? `msgid=${msgid}` : `timestamp=${new Date(oldest.time).toISOString()}`;

  return format(message("CHATHISTORY", ["BEFORE", w.name, ref, String(HISTORY_PAGE)]));
}

/**
 * Folds one chathistory batch into its window: messages we already hold (same msgid) are skipped,
 * the rest are merged by time. History never counts as unread. A short page means nothing older is left.
 */
export function applyHistory(state: ClientState, target: string, msgs: readonly Message[], now: number): ClientState {
  const id = idOf(state, target);
  const w = findWindow(state, id);

  if (!w) return state;
  const held = new Set(w.lines.flatMap((line) => (isSpoken(line) && line.msgid !== "" ? [line.msgid] : [])));
  let seq = state.seq;
  const fresh: Line[] = [];

  for (const msg of msgs) {
    const line = msg.command === "PRIVMSG" || msg.command === "NOTICE" ? spokenLine(state, msg) : null;

    if (!line || (line.msgid !== "" && held.has(line.msgid))) continue;
    held.add(line.msgid);
    fresh.push({ ...line, prefix: "", id: ++seq, time: timeOf(msg, now) });
  }

  // History is always older than what the window holds; live lines keep arrival order, whatever clock stamped them.
  const lines = [...fresh.toSorted((a, b) => a.time - b.time), ...w.lines];
  const history: HistoryStatus = msgs.length < HISTORY_PAGE ? HistoryStatus.Done : HistoryStatus.Idle;

  return updateWindow({ ...state, seq }, id, (win) => ({ ...win, lines, history }));
}
