import { defined } from "@nosplit/protocol";

export interface Completion {
  readonly value: string;
  readonly cursor: number;
  /** State for cycling: the word being completed and where it starts. */
  readonly start: number;
  readonly word: string;
  readonly matches: readonly string[];
  readonly index: number;
}

export interface CompleteRequest {
  readonly value: string;
  readonly cursor: number;
  readonly candidates: readonly string[];
  /** The last completion; pressing Tab again on its result cycles to the next match. */
  readonly previous: Completion | null;
}

function apply(value: string, start: number, end: number, match: string): [string, number] {
  const suffix = start === 0 && !match.startsWith("#") && !match.startsWith("/") ? ": " : " ";
  const before = value.slice(0, start) + match + suffix;

  return [before + value.slice(end).replace(/^ /, ""), before.length];
}

/** irssi-style Tab completion of nicks (with ": " at line start), channels and commands. */
export function complete(request: CompleteRequest): Completion | null {
  const { value, cursor, candidates, previous } = request;

  if (previous && previous.value === value && previous.cursor === cursor && previous.matches.length > 1) {
    const index = (previous.index + 1) % previous.matches.length;
    const [next, at] = apply(value, previous.start, cursor, defined(previous.matches[index], "index wraps within matches"));

    return { ...previous, value: next, cursor: at, index };
  }

  const start = value.lastIndexOf(" ", cursor - 1) + 1;
  const word = value.slice(start, cursor).toLowerCase();

  if (word === "") return null;

  const matches = candidates.filter((c) => c.toLowerCase().startsWith(word));
  const first = matches[0];

  if (first === undefined) return null;
  const [next, at] = apply(value, start, cursor, first);

  return { value: next, cursor: at, start, word, matches, index: 0 };
}
