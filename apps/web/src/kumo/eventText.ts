import type { EventLine, Presence } from "./blocks.ts";

const why = (reason: string) => (reason === "" ? "" : ` (${reason})`);

/** Plain sentences for channel events. */
export function eventText(line: EventLine): string {
  switch (line.kind) {
    case "join":
      return `${line.nick} joined`;
    case "part":
      return `${line.nick} left${why(line.reason)}`;
    case "quit":
      return `${line.nick} quit${why(line.reason)}`;
    case "kick":
      return `${line.by} removed ${line.nick}${why(line.reason)}`;
    case "nick":
      return line.self ? `You are now ${line.next}` : `${line.nick} is now ${line.next}`;
    case "topic":
      return line.text === "" ? `${line.nick} cleared the topic` : `${line.nick} changed the topic to: ${line.text}`;
    case "mode":
      return `${line.by} set ${line.modes}`;
    case "names":
      return `In ${line.channel}: ${line.names.join(", ")}`;
    case "info":
    case "error":
      return line.text;
  }
}

function nickList(nicks: readonly string[]): string {
  if (nicks.length > 3) return `${nicks.slice(0, 2).join(", ")} and ${nicks.length - 2} others`;

  return nicks.length < 2 ? nicks.join("") : `${nicks.slice(0, -1).join(", ")} and ${nicks.at(-1) ?? ""}`;
}

/** "alice and bob joined, carol left and rejoined": each nick's first and last move in a run. */
export function presenceText(lines: readonly Presence[]): string {
  const moves = new Map<string, { first: boolean; last: boolean }>();

  for (const line of lines) {
    const joined = line.kind === "join";
    moves.set(line.nick, { first: moves.get(line.nick)?.first ?? joined, last: joined });
  }

  const phrases = new Map<string, string[]>();

  for (const [nick, { first, last }] of moves) {
    const phrase = first === last ? (first ? "joined" : "left") : first ? "joined and left" : "left and rejoined";
    phrases.set(phrase, [...(phrases.get(phrase) ?? []), nick]);
  }

  return [...phrases].map(([phrase, nicks]) => `${nickList(nicks)} ${phrase}`).join(", ");
}
