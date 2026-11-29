import { EventKind, type Member } from "../../wire/events.ts";
import { ChannelMode } from "./limits.ts";

// Ergo's auditorium mode (+u): unprivileged members (no prefix mode) see only privileged ones in NAMES and WHO, and
// an unprivileged member's joins, parts, quits and identity changes reach only privileged members and itself.
// It is how a channel of tens of thousands avoids O(members) deliveries per join.
export const AUDITORIUM = ChannelMode.Auditorium;

// Events whose reach shrinks in an auditorium when their subject is unprivileged.
export const PRESENCE: ReadonlySet<EventKind> = new Set([EventKind.Join, EventKind.Part, EventKind.Quit, EventKind.Nick, EventKind.Away, EventKind.Account, EventKind.Setname]);

export function isAuditorium(modes: string | undefined): boolean {
  return modes?.includes(AUDITORIUM) === true;
}

// Who `viewer` (a sid) may list: everyone, or in an auditorium only privileged members unless it is privileged itself.
export function visibleMembers(members: readonly Member[], modes: string | undefined, viewer: string): readonly Member[] {
  if (!isAuditorium(modes) || members.some((member) => member.sid === viewer && member.modes !== "")) return members;

  return members.filter((member) => member.modes !== "");
}
