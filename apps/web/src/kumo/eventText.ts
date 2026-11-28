import type { Block } from "./blocks.ts";

type EventLine = Extract<Block, { kind: "event" }>["line"];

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
