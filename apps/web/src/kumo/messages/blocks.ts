import { isSpoken } from "../../irc/state/state.ts";
import { LineKind, type Line } from "../../irc/state/types.ts";

export type Spoken = Extract<Line, { kind: typeof LineKind.Message | typeof LineKind.Action | typeof LineKind.Notice }>;

export type Presence = Extract<Line, { kind: typeof LineKind.Join | typeof LineKind.Part | typeof LineKind.Quit }>;

export type EventLine = Exclude<Line, Spoken>;

export const BlockKind = { Group: "group", Presence: "presence", Event: "event" } as const;

export type BlockKind = (typeof BlockKind)[keyof typeof BlockKind];

export type Block =
  | { readonly kind: typeof BlockKind.Group; readonly id: number; readonly nick: string; readonly lines: readonly Spoken[] }
  | { readonly kind: typeof BlockKind.Presence; readonly id: number; readonly lines: readonly Presence[] }
  | { readonly kind: typeof BlockKind.Event; readonly id: number; readonly line: EventLine };

const GAP = 5 * 60_000;

const isPresence = (line: Line): line is Presence => line.kind === LineKind.Join || line.kind === LineKind.Part || line.kind === LineKind.Quit;

/**
 * Groups consecutive messages from one nick within five minutes, the way chat apps stack them, and folds
 * runs of joins, parts and quits into one collapsible row, and replies of several info lines into one.
 */
export function toBlocks(lines: readonly Line[]): Block[] {
  const blocks: Block[] = [];

  for (const line of lines) {
    const last = blocks.at(-1);

    if (isPresence(line)) {
      if (last?.kind === BlockKind.Presence) blocks[blocks.length - 1] = { ...last, lines: [...last.lines, line] };
      else if (last?.kind === BlockKind.Event && isPresence(last.line)) blocks[blocks.length - 1] = { kind: BlockKind.Presence, id: last.id, lines: [last.line, line] };
      else blocks.push({ kind: BlockKind.Event, id: line.id, line });

      continue;
    }

    if (!isSpoken(line)) {
      // Multi-line replies (WHOIS, MOTD) arrive together; one row reads better than one icon per line.
      if (line.kind === LineKind.Info && last?.kind === BlockKind.Event && last.line.kind === LineKind.Info && line.time - last.line.time < 2000) {
        blocks[blocks.length - 1] = { ...last, line: { ...last.line, text: `${last.line.text}\n${line.text}` } };
      } else blocks.push({ kind: BlockKind.Event, id: line.id, line });

      continue;
    }

    const previous = last?.kind === BlockKind.Group ? last.lines.at(-1) : undefined;

    // A notice starts its own group, since only a group's first line carries the "notice" label.
    if (last?.kind === BlockKind.Group && previous && last.nick === line.nick && (previous.kind === LineKind.Notice) === (line.kind === LineKind.Notice) && line.time - previous.time < GAP) {
      blocks[blocks.length - 1] = { ...last, lines: [...last.lines, line] };
    } else {
      blocks.push({ kind: BlockKind.Group, id: line.id, nick: line.nick, lines: [line] });
    }
  }

  return blocks;
}
