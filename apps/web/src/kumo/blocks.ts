import { isSpoken } from "../irc/state.ts";
import type { Line } from "../irc/types.ts";

export type Spoken = Extract<Line, { kind: "message" | "action" | "notice" }>;

export type Presence = Extract<Line, { kind: "join" | "part" | "quit" }>;

export type EventLine = Exclude<Line, Spoken>;

export type Block =
  | { readonly kind: "group"; readonly id: number; readonly nick: string; readonly lines: readonly Spoken[] }
  | { readonly kind: "presence"; readonly id: number; readonly lines: readonly Presence[] }
  | { readonly kind: "event"; readonly id: number; readonly line: EventLine };

const GAP = 5 * 60_000;

const isPresence = (line: Line): line is Presence => line.kind === "join" || line.kind === "part" || line.kind === "quit";

/**
 * Groups consecutive messages from one nick within five minutes, the way chat apps stack them, and folds
 * runs of joins, parts and quits into one collapsible row, and replies of several info lines into one.
 */
export function toBlocks(lines: readonly Line[]): Block[] {
  const blocks: Block[] = [];

  for (const line of lines) {
    const last = blocks.at(-1);

    if (isPresence(line)) {
      if (last?.kind === "presence") blocks[blocks.length - 1] = { ...last, lines: [...last.lines, line] };
      else if (last?.kind === "event" && isPresence(last.line)) blocks[blocks.length - 1] = { kind: "presence", id: last.id, lines: [last.line, line] };
      else blocks.push({ kind: "event", id: line.id, line });

      continue;
    }

    if (!isSpoken(line)) {
      // Multi-line replies (WHOIS, MOTD) arrive together; one row reads better than one icon per line.
      if (line.kind === "info" && last?.kind === "event" && last.line.kind === "info" && line.time - last.line.time < 2000) {
        blocks[blocks.length - 1] = { ...last, line: { ...last.line, text: `${last.line.text}\n${line.text}` } };
      } else blocks.push({ kind: "event", id: line.id, line });

      continue;
    }

    const previous = last?.kind === "group" ? last.lines.at(-1) : undefined;

    // A notice starts its own group, since only a group's first line carries the "notice" label.
    if (last?.kind === "group" && previous && last.nick === line.nick && (previous.kind === "notice") === (line.kind === "notice") && line.time - previous.time < GAP) {
      blocks[blocks.length - 1] = { ...last, lines: [...last.lines, line] };
    } else {
      blocks.push({ kind: "group", id: line.id, nick: line.nick, lines: [line] });
    }
  }

  return blocks;
}
