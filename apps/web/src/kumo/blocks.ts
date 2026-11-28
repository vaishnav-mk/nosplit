import { isSpoken } from "../irc/state.ts";
import type { Line } from "../irc/types.ts";

export type Spoken = Extract<Line, { kind: "message" | "action" | "notice" }>;

export type Block =
  | { readonly kind: "group"; readonly id: number; readonly nick: string; readonly lines: readonly Spoken[] }
  | { readonly kind: "event"; readonly id: number; readonly line: Exclude<Line, Spoken> };

const GAP = 5 * 60_000;

/** Groups consecutive messages from one nick within five minutes, the way chat apps stack them. */
export function toBlocks(lines: readonly Line[]): Block[] {
  const blocks: Block[] = [];

  for (const line of lines) {
    if (!isSpoken(line)) {
      blocks.push({ kind: "event", id: line.id, line });
      continue;
    }

    const last = blocks.at(-1);
    const previous = last?.kind === "group" ? last.lines.at(-1) : undefined;

    if (last?.kind === "group" && previous && last.nick === line.nick && line.time - previous.time < GAP) {
      blocks[blocks.length - 1] = { ...last, lines: [...last.lines, line] };
    } else {
      blocks.push({ kind: "group", id: line.id, nick: line.nick, lines: [line] });
    }
  }

  return blocks;
}
