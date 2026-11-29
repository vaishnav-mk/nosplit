import { defined } from "@nosplit/protocol";
import { match, P } from "ts-pattern";
import { LineKind } from "../../irc/state/types.ts";
import type { EventLine, Presence } from "./blocks.ts";

const why = (reason: string) => (reason === "" ? "" : ` (${reason})`);

/** Plain sentences for channel events. */
export function eventText(line: EventLine): string {
  return match(line)
    .with({ kind: LineKind.Join }, (l) => `${l.nick} joined`)
    .with({ kind: LineKind.Part }, (l) => `${l.nick} left${why(l.reason)}`)
    .with({ kind: LineKind.Quit }, (l) => `${l.nick} quit${why(l.reason)}`)
    .with({ kind: LineKind.Kick }, (l) => `${l.by} removed ${l.nick}${why(l.reason)}`)
    .with({ kind: LineKind.Nick }, (l) => (l.self ? `You are now ${l.next}` : `${l.nick} is now ${l.next}`))
    .with({ kind: LineKind.Topic }, (l) => (l.text === "" ? `${l.nick} cleared the topic` : `${l.nick} changed the topic to: ${l.text}`))
    .with({ kind: LineKind.Mode }, (l) => `${l.by} set ${l.modes}`)
    .with({ kind: LineKind.Names }, (l) => `In ${l.channel}: ${l.names.join(", ")}`)
    .with({ kind: P.union(LineKind.Info, LineKind.Error) }, (l) => l.text)
    .exhaustive();
}

function nickList(nicks: readonly string[]): string {
  if (nicks.length > 3) return `${nicks.slice(0, 2).join(", ")} and ${nicks.length - 2} others`;

  return nicks.length < 2 ? nicks.join("") : `${nicks.slice(0, -1).join(", ")} and ${defined(nicks.at(-1), "at least two nicks")}`;
}

/** "alice and bob joined, carol left and rejoined": each nick's first and last move in a run. */
export function presenceText(lines: readonly Presence[]): string {
  const moves = new Map<string, { first: boolean; last: boolean }>();

  for (const line of lines) {
    const joined = line.kind === LineKind.Join;
    moves.set(line.nick, { first: moves.get(line.nick)?.first ?? joined, last: joined });
  }

  const phrases = new Map<string, string[]>();

  for (const [nick, { first, last }] of moves) {
    const phrase = first === last ? (first ? "joined" : "left") : first ? "joined and left" : "left and rejoined";
    phrases.set(phrase, [...(phrases.get(phrase) ?? []), nick]);
  }

  return [...phrases].map(([phrase, nicks]) => `${nickList(nicks)} ${phrase}`).join(", ");
}
