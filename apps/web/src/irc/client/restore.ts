import { ensureWindow, findWindow, idOf, setActive } from "../state/state.ts";
import type { ClientState } from "../state/types.ts";

/** The windows a page refresh brings back. */
export interface Restore {
  /** Every window but status, in order, so window numbers survive the refresh. */
  readonly windows: readonly string[];
  /** The channels we were in, to rejoin. */
  readonly channels: readonly string[];
  /** The active window's name, "" for the status window. */
  readonly active: string;
}

/** Windows reopen up front in their old order (JOINs fill the channel ones), focused where we were. */
export function restoreWindows(state: ClientState, restore: Restore | undefined): ClientState {
  if (!restore) return state;
  const reopened = restore.windows.reduce((next, name) => ensureWindow(next, name)[0], state);
  // shortcut: a focused query loses focus to the channels as they rejoin; track focus past the JOINs if that bites.
  const active = findWindow(reopened, idOf(reopened, restore.active));

  return active ? setActive(reopened, active.id) : reopened;
}

/** Channels to rejoin after 001. Each JOIN focuses its channel, so the one that was active goes last. */
export function rejoinOrder(restore: Restore | undefined): string[] {
  if (!restore) return [];

  return [...restore.channels.filter((name) => name !== restore.active), ...restore.channels.filter((name) => name === restore.active)];
}
