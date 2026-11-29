// https://modern.ircdocs.horse/#message-format: tags get 8,191 bytes, the rest 512 including CRLF.
export const MAX_TAGS_BYTES = 8191;
export const MAX_BODY_BYTES = 512;

// Bytes buffered without a line ending before the connection is dropped.
export const READQ_BYTES = MAX_TAGS_BYTES + MAX_BODY_BYTES;
export const SENDQ_BYTES = 96 * 1024;

const encoder = new TextEncoder();
const strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
const lenient = new TextDecoder();

// Valid UTF-8 never decodes to a lone surrogate, so a line with invalid bytes carries them as U+DCFF
// and the session spots it with isWellFormed(); a literal U+FFFD stays valid. The session refuses
// such a line whole, so a literal U+FFFD in it turning into U+DCFF too changes nothing.
export function decodeLine(bytes: Uint8Array): string {
  try {
    return strict.decode(bytes);
  } catch {
    return lenient.decode(bytes).replaceAll("\uFFFD", "\uDCFF");
  }
}

export function byteLength(value: string): number {
  return encoder.encode(value).length;
}

export function encodeLine(line: string): Uint8Array {
  return encoder.encode(`${line}\r\n`);
}

export function isTooLong(line: string): boolean {
  if (!line.startsWith("@")) return byteLength(line) + 2 > MAX_BODY_BYTES;

  const space = line.indexOf(" ");

  if (space === -1) return byteLength(line) > MAX_TAGS_BYTES;

  return byteLength(line.slice(0, space + 1)) > MAX_TAGS_BYTES || byteLength(line.slice(space + 1)) + 2 > MAX_BODY_BYTES;
}

// Splits a byte stream on LF, dropping a CR before it. Empty lines are skipped.
export class Framer {
  #pending = new Uint8Array(0);

  // Returns null once more than READQ_BYTES arrive without a line ending.
  push(chunk: Uint8Array): string[] | null {
    const data = new Uint8Array(this.#pending.length + chunk.length);

    data.set(this.#pending);
    data.set(chunk, this.#pending.length);

    const lines: string[] = [];
    let start = 0;

    for (let lf = data.indexOf(10); lf !== -1; lf = data.indexOf(10, start)) {
      const end = lf > start && data[lf - 1] === 13 ? lf - 1 : lf;

      if (end > start) lines.push(decodeLine(data.subarray(start, end)));

      start = lf + 1;
    }

    this.#pending = data.slice(start);

    return this.#pending.length > READQ_BYTES ? null : lines;
  }
}

// WebSocket frames carry one line each; tolerate a trailing or embedded CRLF from lax clients.
export function frameLines(text: string): string[] {
  return text.split(/\r?\n/).filter((line) => line.length > 0);
}

const LF = new Uint8Array([10]);

// binary.ircv3.net frames: TCP's framing, so each line is decoded on its own and only an invalid one is marked.
export function binaryFrameLines(frame: Uint8Array): string[] {
  const framer = new Framer();

  return [...(framer.push(frame) ?? []), ...(framer.push(LF) ?? [])];
}

// Single-consumer async queue bridging callbacks (socket events) to an async iterator.
export class Inbox<T> implements AsyncIterable<T> {
  #items: T[] = [];
  #done = false;
  #wake: (() => void) | null = null;

  push(item: T): void {
    if (this.#done) return;

    this.#items.push(item);
    this.#notify();
  }

  end(): void {
    this.#done = true;
    this.#notify();
  }

  #notify(): void {
    const wake = this.#wake;

    this.#wake = null;
    wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<T> {
    for (;;) {
      if (this.#items.length > 0) {
        yield* this.#items.splice(0);
        continue;
      }

      if (this.#done) return;

      await new Promise<void>((resolve) => {
        this.#wake = resolve;
      });
    }
  }
}
