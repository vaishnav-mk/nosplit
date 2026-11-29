import { isValidNick } from "@nosplit/protocol";
import * as v from "valibot";
import { IrcClient } from "../irc/client/client.ts";
import type { Restore } from "../irc/client/restore.ts";
import { activeWindow } from "../irc/state/state.ts";
import { Status, WindowKind, type ClientState } from "../irc/state/types.ts";
import { ListPref, loadList } from "./prefs.ts";
import type { ConnectRequest } from "./types.ts";

const KEY = "nosplit:session";

// What a refresh reconnects with. Per tab (sessionStorage), so a second tab never fights for the nick; never the password.
const Saved = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    url: v.pipe(v.string(), v.regex(/^wss?:\/\/\S+$/)),
    nick: v.pipe(v.string(), v.check((nick) => isValidNick(nick, 30))),
    windows: v.array(v.string()),
    channels: v.array(v.string()),
    active: v.string(),
  }),
);

export type SavedSession = v.InferOutput<typeof Saved>;

/** The saved session, or null if there's none or it doesn't check out. */
export function loadSession(storage: Pick<Storage, "getItem"> = sessionStorage): SavedSession | null {
  try {
    const result = v.safeParse(Saved, storage.getItem(KEY));

    return result.success ? result.output : null;
  } catch {
    // Storage disabled.
    return null;
  }
}

/** Remembers the open windows while connected; called on every state change, so it only writes when they differ. */
export function saveSession(url: string, state: ClientState): void {
  if (state.status !== Status.Connected) return;
  const active = activeWindow(state);

  const saved: SavedSession = {
    url,
    nick: state.nick,
    windows: state.windows.filter((w) => w.kind !== WindowKind.Status).map((w) => w.name),
    channels: state.windows.filter((w) => w.kind === WindowKind.Channel && w.joined).map((w) => w.name),
    active: active.kind === WindowKind.Status ? "" : active.name,
  };

  const json = JSON.stringify(saved);

  try {
    if (sessionStorage.getItem(KEY) !== json) sessionStorage.setItem(KEY, json);
  } catch {
    // Storage disabled: a refresh starts over.
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was saved.
  }
}

export function openClient({ nick, url, sasl }: ConnectRequest, restore?: Restore): IrcClient {
  const client = new IrcClient({
    url,
    nick,
    realname: "nosplit web",
    sasl,
    restore,
    // Read from storage on every connect, so a reconnect joins what was starred since the page loaded.
    favourites: () => loadList(ListPref.Favourites),
    buddies: () => loadList(ListPref.Buddies),
  });

  client.start();

  return client;
}
