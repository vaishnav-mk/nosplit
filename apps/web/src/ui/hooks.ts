import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import type { IrcClient } from "../irc/client/client.ts";
import type { ClientState } from "../irc/state/types.ts";

export function useClientState(client: IrcClient): ClientState {
  return useSyncExternalStore(client.store.subscribe, client.store.get);
}

/** The current time, refreshed every `ms`. */
export function useNow(ms: number): number {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);

    return () => clearInterval(timer);
  }, [ms]);

  return now;
}

export interface LogScroll {
  /** Changes when the window changes; the log re-pins to the bottom. */
  readonly key: string;
  readonly count: number;
  /** Id of the first line, so a prepended history page keeps the reader's place. */
  readonly first: number;
  /** Called when the reader nears the top, to load older lines. */
  readonly onTop: () => void;
}

/** Keeps a scroll container pinned to the bottom unless the reader scrolled up, and anchored when history arrives above. */
export function useLogScroll({ key, count, first, onTop }: LogScroll): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const top = useRef(onTop);
  const last = useRef({ key, first, height: 0 });

  useLayoutEffect(() => {
    top.current = onTop;
  });

  useEffect(() => {
    const el = ref.current;

    if (!el) return;

    const onScroll = () => {
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;

      if (el.scrollTop < 300) top.current();
    };

    el.addEventListener("scroll", onScroll, { passive: true });

    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  useLayoutEffect(() => {
    pinned.current = true;
  }, [key]);

  useLayoutEffect(() => {
    const el = ref.current;

    if (!el) return;
    const previous = last.current;

    if (pinned.current) el.scrollTop = el.scrollHeight;
    else if (previous.key === key && previous.first !== first) el.scrollTop += el.scrollHeight - previous.height;
    last.current = { key, first, height: el.scrollHeight };
  }, [key, count, first]);

  return ref;
}

/** irssi window keys: Alt+1..9 and Alt+0 for windows 1-10, Ctrl+N / Ctrl+P for next and previous. */
export function useWindowKeys(client: IrcClient): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { windows, active } = client.store.get();
      const index = windows.findIndex((w) => w.id === active);
      const digit = /^Digit(\d)$/.exec(e.code)?.[1];
      let target: number | null = null;

      if (e.altKey && !e.ctrlKey && !e.metaKey && digit !== undefined) target = digit === "0" ? 9 : Number(digit) - 1;
      else if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === "n" || e.key === "p")) {
        target = (index + (e.key === "n" ? 1 : windows.length - 1)) % windows.length;
      }

      const w = target === null ? undefined : windows[target];

      if (target === null) return;
      e.preventDefault();

      if (w) client.activate(w.id);
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [client]);
}

/** Whether a media query matches, following changes. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = matchMedia(query);
      list.addEventListener("change", onChange);

      return () => list.removeEventListener("change", onChange);
    },
    () => matchMedia(query).matches,
  );
}
