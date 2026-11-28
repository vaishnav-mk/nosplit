const LF = 0x0a;
const CR = 0x0d;

export const MAX_PENDING_BYTES = 65_536;

// Splits a TCP byte stream into lines. Accepts CRLF or bare LF, drops empty lines.
// Works on bytes so invalid UTF-8 survives until the caller decides what to do with it.
export class LineSplitter {
  private pending = new Uint8Array(0);

  push(chunk: Uint8Array): Uint8Array<ArrayBuffer>[] {
    const data = new Uint8Array(this.pending.length + chunk.length);
    data.set(this.pending, 0);
    data.set(chunk, this.pending.length);
    const lines: Uint8Array<ArrayBuffer>[] = [];
    let start = 0;

    for (let i = data.indexOf(LF); i !== -1; i = data.indexOf(LF, start)) {
      const end = i > start && data[i - 1] === CR ? i - 1 : i;

      if (end > start) {
        lines.push(data.slice(start, end));
      }

      start = i + 1;
    }

    this.pending = data.slice(start);

    return lines;
  }

  get pendingBytes(): number {
    return this.pending.length;
  }
}

const decoder = new TextDecoder("utf-8", { fatal: true });

// text.ircv3.net frames must be UTF-8. Lines that aren't go out as binary frames,
// so the server sees the client's real bytes instead of replacement characters.
export function frameFor(line: Uint8Array<ArrayBuffer>): string | Uint8Array<ArrayBuffer> {
  try {
    return decoder.decode(line);
  } catch {
    return line;
  }
}

// One IRC message per frame; tolerate servers that add CRLF anyway.
export function frameToLine(frame: string): string {
  return frame.replace(/[\r\n]+$/u, "") + "\r\n";
}
