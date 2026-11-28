const pad = (n: number) => String(n).padStart(2, "0");

export function hhmm(time: number): string {
  const d = new Date(time);

  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A stable colour slot for a nick, for avatars. */
export function nickSlot(nick: string, slots: number): number {
  let hash = 0;

  for (const char of nick.toLowerCase()) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;

  return hash % slots;
}
