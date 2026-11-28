import type { Tags } from "./message.ts";

const ESCAPES: ReadonlyMap<string, string> = new Map([
  [":", ";"],
  ["s", " "],
  ["\\", "\\"],
  ["r", "\r"],
  ["n", "\n"],
]);

export function escapeTagValue(value: string): string {
  return value.replace(/[\\; \r\n]/g, (char) => {
    if (char === ";") return "\\:";

    if (char === " ") return "\\s";

    if (char === "\r") return "\\r";

    if (char === "\n") return "\\n";

    return "\\\\";
  });
}

// Unknown escapes drop the backslash; a trailing lone backslash is dropped (IRCv3 message-tags).
export function unescapeTagValue(value: string): string {
  return value.replace(/\\(.?)/gs, (_, next: string) => ESCAPES.get(next) ?? next);
}

// Later duplicates win, per IRCv3 message-tags.
export function parseTags(raw: string): Tags {
  const tags = new Map<string, string>();

  for (const item of raw.split(";")) {
    const eq = item.indexOf("=");
    const key = eq === -1 ? item : item.slice(0, eq);

    if (key === "") continue;
    tags.set(key, eq === -1 ? "" : unescapeTagValue(item.slice(eq + 1)));
  }

  return tags;
}

export function formatTags(tags: Tags): string {
  const parts: string[] = [];

  for (const [key, value] of tags) {
    parts.push(value === "" ? key : `${key}=${escapeTagValue(value)}`);
  }

  return parts.join(";");
}
