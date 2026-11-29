import { defined, fold } from "@nosplit/protocol";
import { defaultServer } from "./isupport.ts";
import { HistoryStatus, LineKind, Status, WindowKind, type Activity, type ClientState, type IrcWindow, type LineData, type SpokenData } from "./types.ts";

export const STATUS_ID = "*";
const MAX_LINES = 1000;

function emptyWindow(id: string, name: string, kind: WindowKind): IrcWindow {
  return {
    id,
    name,
    kind,
    lines: [],
    topic: "",
    modes: "",
    members: new Map(),
    joined: false,
    syncing: false,
    unread: 0,
    highlights: 0,
    activity: 0,
    history: HistoryStatus.Idle,
  };
}

export function initialState(nick: string): ClientState {
  return {
    status: Status.Connecting,
    nick,
    userModes: "",
    away: false,
    server: defaultServer,
    caps: new Set(),
    windows: [emptyWindow(STATUS_ID, "status", WindowKind.Status)],
    active: STATUS_ID,
    seq: 0,
    whois: new Map(),
    list: { entries: [], loading: false, quiet: false },
    monitor: new Map(),
  };
}

export function idOf(state: ClientState, name: string): string {
  return fold(name, state.server.casemapping);
}

export function sameNick(state: ClientState, a: string, b: string): boolean {
  return idOf(state, a) === idOf(state, b);
}

export function isChannel(state: ClientState, name: string): boolean {
  return name !== "" && state.server.chantypes.includes(name.charAt(0));
}

export function findWindow(state: ClientState, id: string): IrcWindow | undefined {
  return state.windows.find((w) => w.id === id);
}

export function activeWindow(state: ClientState): IrcWindow {
  return defined(findWindow(state, state.active), `active window ${state.active} exists`);
}

/** Returns the id of the window for `name`, creating it if needed. */
export function ensureWindow(state: ClientState, name: string): [ClientState, string] {
  const id = idOf(state, name);

  if (findWindow(state, id)) return [state, id];

  const kind = isChannel(state, name) ? WindowKind.Channel : WindowKind.Query;

  return [{ ...state, windows: [...state.windows, emptyWindow(id, name, kind)] }, id];
}

export function updateWindow(state: ClientState, id: string, update: (w: IrcWindow) => IrcWindow): ClientState {
  return { ...state, windows: state.windows.map((w) => (w.id === id ? update(w) : w)) };
}

export function isSpoken<T extends LineData>(line: T): line is Extract<T, SpokenData> {
  return line.kind === LineKind.Message || line.kind === LineKind.Action || line.kind === LineKind.Notice;
}

export function addLine(state: ClientState, id: string, data: LineData, time: number): ClientState {
  const seq = state.seq + 1;
  const isActive = state.active === id;
  const spoken = isSpoken(data);
  const highlight = isSpoken(data) && !data.self && data.highlight;

  return updateWindow({ ...state, seq }, id, (w) => {
    const hot = highlight || (spoken && !data.self && w.kind === WindowKind.Query);
    const level: Activity = hot ? 3 : !spoken ? 1 : data.self ? 0 : 2;
    const lines = [...w.lines, { ...data, id: seq, time }];

    return {
      ...w,
      lines: lines.length > MAX_LINES ? lines.slice(-MAX_LINES) : lines,
      unread: isActive || !spoken || data.self ? w.unread : w.unread + 1,
      highlights: isActive || !hot ? w.highlights : w.highlights + 1,
      activity: isActive ? 0 : level > w.activity ? level : w.activity,
    };
  });
}

/** Adds a line to the window for `name` (status when empty), creating it if needed. */
export function addTo(state: ClientState, name: string, data: LineData, time: number): ClientState {
  if (name === "") return addLine(state, STATUS_ID, data, time);

  const [next, id] = ensureWindow(state, name);

  return addLine(next, id, data, time);
}

export function addActive(state: ClientState, data: LineData, time: number): ClientState {
  return addLine(state, state.active, data, time);
}

export function setActive(state: ClientState, id: string): ClientState {
  if (!findWindow(state, id)) return state;

  return updateWindow({ ...state, active: id }, id, (w) => ({ ...w, unread: 0, highlights: 0, activity: 0 }));
}

export function closeWindow(state: ClientState, id: string): ClientState {
  if (id === STATUS_ID) return state;

  const index = state.windows.findIndex((w) => w.id === id);
  const windows = state.windows.filter((w) => w.id !== id);
  const fallback = defined(windows[Math.max(0, index - 1)], "the status window is never closed").id;

  return state.active === id ? setActive({ ...state, windows }, fallback) : { ...state, windows };
}

/** After a drop: say so in status and every joined channel, which are now left and empty. In-flight history requests are forgotten. */
export function disconnected(state: ClientState, status: Status, text: string, time: number): ClientState {
  const joined = state.windows.filter((w) => w.joined).map((w) => w.id);

  const windows = state.windows.map((w) => {
    const history = w.history === HistoryStatus.Loading ? HistoryStatus.Idle : w.history;

    return w.kind === WindowKind.Channel ? { ...w, history, joined: false, members: new Map() } : { ...w, history };
  });

  let next: ClientState = { ...state, windows, status, monitor: new Map(), list: { ...state.list, loading: false, quiet: false } };

  for (const id of [STATUS_ID, ...joined]) next = addLine(next, id, { kind: LineKind.Error, text }, time);

  return next;
}

export function isHighlight(nick: string, text: string): boolean {
  const escaped = nick.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const edge = "[\\w\\[\\]\\\\`^{}|-]";

  return nick !== "" && new RegExp(`(?<!${edge})${escaped}(?!${edge})`, "i").test(text);
}
