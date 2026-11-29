import { parseSource, type Message } from "@nosplit/protocol";
import { addLine, closeWindow, ensureWindow, findWindow, idOf, sameNick, setActive, updateWindow } from "../state/state.ts";
import { LineKind, WindowKind, type ClientState, type IrcWindow, type LineData, type Member } from "../state/types.ts";

function withMembers(w: IrcWindow, edit: (members: Map<string, Member>) => void): IrcWindow {
  const members = new Map(w.members);
  edit(members);

  return { ...w, members };
}

function sourceOf(msg: Message): { nick: string; userhost: string } {
  const source = parseSource(msg.source ?? "");

  return source ? { nick: source.nick, userhost: `${source.user}@${source.host}` } : { nick: msg.source ?? "", userhost: "" };
}

/** Applies `edit` and a line to every window where `nick` is present (channels it's in, and its query). */
function everywhere(state: ClientState, nick: string, data: LineData, time: number, edit: (w: IrcWindow) => IrcWindow): ClientState {
  const key = idOf(state, nick);
  let next = state;

  for (const w of state.windows) {
    const present = w.members.has(key) || (w.kind === WindowKind.Query && w.id === key);

    if (present || (w.kind === WindowKind.Status && sameNick(state, nick, state.nick))) {
      const edited = edit(w);
      next = addLine(updateWindow(next, w.id, () => edited), edited.id, data, time);
    }
  }

  return next;
}

export function handleJoin(state: ClientState, msg: Message, time: number): ClientState {
  const channel = msg.params[0] ?? "";
  const { nick, userhost } = sourceOf(msg);
  const self = sameNick(state, nick, state.nick);
  const [created, id] = ensureWindow(state, channel);

  let next = updateWindow(created, id, (w) =>
    self
      ? { ...w, name: channel, joined: true, members: new Map(), syncing: false }
      : withMembers(w, (m) => m.set(idOf(state, nick), { nick, prefixes: "", away: false, userhost })),
  );

  if (self) next = setActive(next, id);

  return addLine(next, id, { kind: LineKind.Join, nick, userhost, channel }, time);
}

export function handlePart(state: ClientState, msg: Message, time: number): ClientState {
  const [channel = "", reason = ""] = msg.params;
  const { nick, userhost } = sourceOf(msg);
  const id = idOf(state, channel);

  if (!findWindow(state, id)) return state;

  if (sameNick(state, nick, state.nick)) return closeWindow(state, id);

  const next = updateWindow(state, id, (w) => withMembers(w, (m) => m.delete(idOf(state, nick))));

  return addLine(next, id, { kind: LineKind.Part, nick, userhost, channel, reason }, time);
}

export function handleKick(state: ClientState, msg: Message, time: number): ClientState {
  const [channel = "", victim = "", reason = ""] = msg.params;
  const id = idOf(state, channel);

  if (!findWindow(state, id)) return state;

  const self = sameNick(state, victim, state.nick);

  const next = updateWindow(state, id, (w) =>
    self ? { ...w, joined: false, members: new Map() } : withMembers(w, (m) => m.delete(idOf(state, victim))),
  );

  return addLine(next, id, { kind: LineKind.Kick, nick: victim, by: sourceOf(msg).nick, channel, reason }, time);
}

export function handleQuit(state: ClientState, msg: Message, time: number): ClientState {
  const { nick, userhost } = sourceOf(msg);
  const key = idOf(state, nick);
  const data: LineData = { kind: LineKind.Quit, nick, userhost, reason: msg.params[0] ?? "" };

  return everywhere(state, nick, data, time, (w) => withMembers(w, (m) => m.delete(key)));
}

export function handleNick(state: ClientState, msg: Message, time: number): ClientState {
  const nick = sourceOf(msg).nick;
  const next = msg.params[0] ?? nick;
  const self = sameNick(state, nick, state.nick);

  const oldKey = idOf(state, nick),
    newKey = idOf(state, next);

  const renamed = everywhere(state, nick, { kind: LineKind.Nick, nick, next, self }, time, (w) => {
    if (w.kind === WindowKind.Query && w.id === oldKey) return { ...w, id: newKey, name: next };

    return withMembers(w, (m) => {
      const member = m.get(oldKey);

      if (!member) return;
      m.delete(oldKey);
      m.set(newKey, { ...member, nick: next });
    });
  });

  const active = renamed.active === oldKey && !findWindow(renamed, oldKey) ? newKey : renamed.active;

  return { ...renamed, nick: self ? next : renamed.nick, active };
}

export function handleAway(state: ClientState, msg: Message): ClientState {
  const key = idOf(state, sourceOf(msg).nick);
  const away = msg.params.length > 0;

  return {
    ...state,
    windows: state.windows.map((w) => {
      const member = w.members.get(key);

      return member ? withMembers(w, (m) => m.set(key, { ...member, away })) : w;
    }),
  };
}

export function handleTopic(state: ClientState, msg: Message, time: number): ClientState {
  const [channel = "", text = ""] = msg.params;
  const id = idOf(state, channel);

  if (!findWindow(state, id)) return state;

  const next = updateWindow(state, id, (w) => ({ ...w, topic: text }));

  return addLine(next, id, { kind: LineKind.Topic, nick: sourceOf(msg).nick, channel, text }, time);
}
