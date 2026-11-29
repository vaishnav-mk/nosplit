import { isChannelName, isValidNick } from "@nosplit/protocol";
import { useCallback, useState } from "react";
import * as v from "valibot";

export const Skin = { Classic: "classic", Kumo: "kumo" } as const;

export type Skin = (typeof Skin)[keyof typeof Skin];

export const Theme = { Light: "light", Dark: "dark" } as const;

export type Theme = (typeof Theme)[keyof typeof Theme];

function read(key: string): string | null {
  try {
    return localStorage.getItem(`nosplit:${key}`);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(`nosplit:${key}`, value);
  } catch {
    // Private mode or storage disabled: the preference lasts for this page only.
  }
}

/** A localStorage-backed preference; `decode` turns the stored string (or null) into a valid value. */
export function usePref<T extends string>(key: string, decode: (stored: string | null) => T): [T, (value: T) => void] {
  const [value, setValue] = useState(() => decode(read(key)));

  const update = useCallback(
    (next: T) => {
      write(key, next);
      setValue(next);
    },
    [key],
  );

  return [value, update];
}

// Stored values are untrusted (old versions, other tabs, hand edits): anything unexpected falls back to the default.
export const decodeSkin = (stored: string | null): Skin => v.parse(v.fallback(v.picklist(Object.values(Skin)), Skin.Classic), stored);

export const decodeTheme = (stored: string | null): Theme =>
  v.parse(v.fallback(v.picklist(Object.values(Theme)), () => (matchMedia("(prefers-color-scheme: dark)").matches ? Theme.Dark : Theme.Light)), stored);

export const decodeText = (stored: string | null): string => v.parse(v.fallback(v.string(), ""), stored);

export const Flag = { On: "on", Off: "off" } as const;

export type Flag = (typeof Flag)[keyof typeof Flag];

/** On by default only where there's room for it; /nicklist overrides either way. */
export const decodeNicklist = (stored: string | null): Flag =>
  v.parse(v.fallback(v.picklist(Object.values(Flag)), () => (matchMedia("(min-width: 768px)").matches ? Flag.On : Flag.Off)), stored);

/** Saved name lists: favourite channels (joined on every connect) and buddies (MONITORed). */
export const ListPref = { Favourites: "favourites", Buddies: "buddies" } as const;

export type ListPref = (typeof ListPref)[keyof typeof ListPref];

const names = (valid: (name: string) => boolean) => v.pipe(v.string(), v.parseJson(), v.array(v.string()), v.filterItems(valid));

// Entries that no longer check out are dropped one by one, so a single bad name doesn't lose the list.
const LISTS = { [ListPref.Favourites]: names((name) => isChannelName(name, "#&", 200)), [ListPref.Buddies]: names((nick) => isValidNick(nick, 30)) };

export function loadList(key: ListPref, stored: string | null = read(key)): string[] {
  const result = v.safeParse(LISTS[key], stored);

  return result.success ? result.output : [];
}

export function saveList(key: ListPref, list: readonly string[]): void {
  write(key, JSON.stringify(list));
}

/** Where desktop clients connect. Plain text for now; TLS on the same port is planned. */
export const TCP_HOST = "nosplit.vaishnav.one";
export const TCP_PORT = 6667;

/** Same-origin /irc over ws or wss, matching the page. */
export function defaultServerUrl(): string {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/irc`;
}
