import { format, message, stripFormatting } from "@nosplit/protocol";
import { match } from "ts-pattern";
import { idOf } from "./state.ts";
import type { ClientState, IrcWindow, ListEntry, Member, ServerInfo } from "./types.ts";

export const MemberAction = { Op: "op", Deop: "deop", Voice: "voice", Devoice: "devoice", Kick: "kick", Ban: "ban" } as const;

export type MemberAction = (typeof MemberAction)[keyof typeof MemberAction];

/** The channel mode letter behind a membership prefix, "" when the server has none. */
function letterOf(info: ServerInfo, char: string): string {
  const index = info.prefixChars.indexOf(char);

  return index < 0 ? "" : info.modes.prefixes.charAt(index);
}

/** Whether we hold @ (or anything ranked above it) in a channel. */
export function canModerate(state: ClientState, w: IrcWindow): boolean {
  const own = w.members.get(idOf(state, state.nick))?.prefixes.charAt(0) ?? "";
  const op = state.server.prefixChars.indexOf("@");

  return own !== "" && op >= 0 && state.server.prefixChars.indexOf(own) <= op;
}

/** +t channels take topics from ops only. */
export function canSetTopic(state: ClientState, w: IrcWindow): boolean {
  return w.joined && (canModerate(state, w) || !w.modes.includes("t"));
}

/** `*!*@host` when we know the host, else `nick!*@*`. */
export function banMask(member: Member): string {
  const host = member.userhost.split("@")[1] ?? "";

  return host === "" ? `${member.nick}!*@*` : `*!*@${host}`;
}

/** The moderation actions on offer for a member: none unless we're an op there. */
export function memberActions(state: ClientState, w: IrcWindow, member: Member): MemberAction[] {
  if (!canModerate(state, w)) return [];
  const actions: MemberAction[] = [member.prefixes.includes("@") ? MemberAction.Deop : MemberAction.Op];

  if (letterOf(state.server, "+") !== "") actions.push(member.prefixes.includes("+") ? MemberAction.Devoice : MemberAction.Voice);

  return [...actions, MemberAction.Kick, MemberAction.Ban];
}

/** The line for a moderation action; `reason` is only used by Kick. */
export function actionLine(state: ClientState, w: IrcWindow, member: Member, action: MemberAction, reason: string): string {
  const mode = (sign: string, char: string) => format(message("MODE", [w.name, `${sign}${letterOf(state.server, char)}`, member.nick]));

  return match(action)
    .with(MemberAction.Op, () => mode("+", "@"))
    .with(MemberAction.Deop, () => mode("-", "@"))
    .with(MemberAction.Voice, () => mode("+", "+"))
    .with(MemberAction.Devoice, () => mode("-", "+"))
    .with(MemberAction.Kick, () => format(message("KICK", reason.trim() ? [w.name, member.nick, reason.trim()] : [w.name, member.nick])))
    .with(MemberAction.Ban, () => format(message("MODE", [w.name, "+b", banMask(member)])))
    .exhaustive();
}

/** The channel browser: name or topic contains the query, biggest first. */
export function browseChannels(entries: readonly ListEntry[], query: string): ListEntry[] {
  const q = query.trim().toLowerCase();

  return entries
    .filter((e) => q === "" || e.name.toLowerCase().includes(q) || stripFormatting(e.topic).toLowerCase().includes(q))
    .toSorted((a, b) => b.users - a.users || a.name.localeCompare(b.name));
}

/** Whether a saved list (favourites, buddies) holds `name`, casefolded. */
export function hasName(state: ClientState, list: readonly string[], name: string): boolean {
  return list.some((entry) => idOf(state, entry) === idOf(state, name));
}

/** Adds `name` to a saved list, or takes it out if it's there. */
export function toggleName(state: ClientState, list: readonly string[], name: string): string[] {
  return hasName(state, list, name) ? list.filter((entry) => idOf(state, entry) !== idOf(state, name)) : [...list, name];
}
