import { formatTags, parseTags } from "./tags.ts";

export type Tags = ReadonlyMap<string, string>;

export interface Message {
  readonly tags: Tags;
  readonly source: string | null;
  readonly command: string;
  readonly params: readonly string[];
}

const EMPTY_TAGS: Tags = new Map();
const COMMAND = /^(?:[A-Za-z]+|\d{3})$/;
const UNSAFE = /[\0\r\n]/;

// Only ' ' separates; tabs belong to the token (modern.ircdocs.horse, parser-tests).
function token(line: string, start: number): number {
  const end = line.indexOf(" ", start);

  return end === -1 ? line.length : end;
}

function skipSpaces(line: string, start: number): number {
  let index = start;

  while (line[index] === " ") index++;

  return index;
}

export function parse(line: string): Message | null {
  const text = line.replace(/\r?\n?$/, "");
  let index = skipSpaces(text, 0);
  let tags = EMPTY_TAGS;
  let source: string | null = null;

  if (text[index] === "@") {
    const end = token(text, index);

    tags = parseTags(text.slice(index + 1, end));
    index = skipSpaces(text, end);
  }

  if (text[index] === ":") {
    const end = token(text, index);

    source = text.slice(index + 1, end);

    if (source === "") return null;
    index = skipSpaces(text, end);
  }

  const commandEnd = token(text, index);
  const command = text.slice(index, commandEnd);

  if (!COMMAND.test(command)) return null;

  const params: string[] = [];

  index = skipSpaces(text, commandEnd);

  while (index < text.length) {
    if (text[index] === ":") {
      params.push(text.slice(index + 1));
      break;
    }

    const end = token(text, index);

    params.push(text.slice(index, end));
    index = skipSpaces(text, end);
  }

  return { tags, source, command: command.toUpperCase(), params };
}

// Throws on input that cannot be one IRC line, so user text can never inject extra params or lines.
export function format(message: Message): string {
  const parts: string[] = [];

  if (message.tags.size > 0) parts.push(`@${formatTags(message.tags)}`);

  if (message.source !== null) parts.push(`:${message.source}`);
  parts.push(message.command);

  const last = message.params.length - 1;

  for (const [index, param] of message.params.entries()) {
    if (UNSAFE.test(param)) throw new RangeError(`IRC param contains NUL, CR or LF: ${JSON.stringify(param)}`);

    const needsColon = param === "" || param.startsWith(":") || param.includes(" ");

    if (needsColon && index !== last) throw new RangeError(`only the last IRC param may be empty or contain spaces: ${JSON.stringify(param)}`);
    parts.push(needsColon ? `:${param}` : param);
  }

  const line = parts.join(" ");

  if (UNSAFE.test(line)) throw new RangeError(`IRC line contains NUL, CR or LF: ${JSON.stringify(line)}`);

  return line;
}

export function message(command: string, params: readonly string[], source: string | null = null, tags: Tags = EMPTY_TAGS): Message {
  return { tags, source, command: command.toUpperCase(), params };
}
