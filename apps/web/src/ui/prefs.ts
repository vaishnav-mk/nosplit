import { useCallback, useState } from "react";

export type Skin = "classic" | "kumo";

export type Theme = "light" | "dark";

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

export const decodeSkin = (stored: string | null): Skin => (stored === "kumo" ? "kumo" : "classic");

export const decodeTheme = (stored: string | null): Theme =>
  stored === "light" || stored === "dark" ? stored : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

export const decodeText = (stored: string | null): string => stored ?? "";

export const decodeFlag = (stored: string | null): "on" | "off" => (stored === "off" ? "off" : "on");

/** Where desktop clients connect. Plain text for now; TLS on the same port is planned. */
export const TCP_HOST = "irc.vaishnav.one";
export const TCP_PORT = 6667;

/** Same-origin /irc over ws or wss, matching the page. */
export function defaultServerUrl(): string {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/irc`;
}
