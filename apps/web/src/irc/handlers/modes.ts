import { parseModes, parseSource, type ModeChange } from "@nosplit/protocol";
import { sortPrefixes } from "../state/isupport.ts";
import { addLine, addTo, findWindow, idOf, isChannel, updateWindow } from "../state/state.ts";
import { LineKind, type ClientState, type IrcWindow } from "../state/types.ts";

function applyFlags(flags: string, changes: readonly ModeChange[], tracked: string): string {
  let next = flags;

  for (const { add, mode } of changes) {
    if (!tracked.includes(mode)) continue;
    next = next.replace(mode, "");

    if (add) next += mode;
  }

  return next;
}

function applyChannelModes(state: ClientState, w: IrcWindow, changes: readonly ModeChange[]): IrcWindow {
  const { modes, prefixChars } = state.server;
  const members = new Map(w.members);

  for (const { add, mode, arg } of changes) {
    const index = modes.prefixes.indexOf(mode);
    const key = idOf(state, arg ?? "");
    const member = members.get(key);

    if (index < 0 || !member) continue;
    const char = prefixChars.charAt(index);
    const prefixes = add ? member.prefixes + char : member.prefixes.replace(char, "");
    members.set(key, { ...member, prefixes: sortPrefixes(state.server, prefixes) });
  }

  const tracked = modes.flags + modes.always + modes.onSet;

  return { ...w, members, modes: applyFlags(w.modes, changes, tracked) };
}

/** MODE from the server: channel modes, membership prefixes and our user modes. */
export function handleMode(state: ClientState, params: readonly string[], source: string, time: number): ClientState {
  const [target = "", modeString = "", ...args] = params;
  const by = parseSource(source)?.nick ?? source;
  const modes = [modeString, ...args].join(" ");

  if (!isChannel(state, target)) {
    const changes = parseModes(modeString, [], { ...state.server.modes, flags: modeString.replace(/[+-]/g, "") }).changes;
    const userModes = applyFlags(state.userModes, changes, modeString);

    return addTo({ ...state, userModes }, "", { kind: LineKind.Mode, target, modes, by }, time);
  }

  const id = idOf(state, target);

  if (!findWindow(state, id)) return state;

  const changes = parseModes(modeString, args, state.server.modes).changes;
  const next = updateWindow(state, id, (w) => applyChannelModes(state, w, changes));

  return addLine(next, id, { kind: LineKind.Mode, target, modes, by }, time);
}

/** RPL_CHANNELMODEIS: replaces the channel's flags. */
export function setChannelModes(state: ClientState, channel: string, params: readonly string[]): ClientState {
  const [modeString = "", ...args] = params;
  const changes = parseModes(modeString, args, state.server.modes).changes;

  return updateWindow(state, idOf(state, channel), (w) => applyChannelModes(state, { ...w, modes: "" }, changes));
}
