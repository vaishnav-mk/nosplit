// A minimal IRC-over-WebSocket client for live scenarios. Node 26: global WebSocket, types stripped.
export const URL_DEFAULT = "wss://nosplit-dev-core.wishee.workers.dev/irc";

export class Client {
  readonly name: string;
  readonly lines: string[] = [];
  #cursor = 0;
  #ws: WebSocket;
  #waiters: (() => void)[] = [];
  #closed = false;

  private constructor(name: string, ws: WebSocket) {
    this.name = name;
    this.#ws = ws;
    ws.addEventListener("message", (event) => {
      const line = String(event.data);

      this.lines.push(line);

      if (process.env.VERBOSE) console.log(`${name} <- ${line}`);

      for (const wake of this.#waiters.splice(0)) wake();
    });
    ws.addEventListener("close", () => {
      this.#closed = true;

      for (const wake of this.#waiters.splice(0)) wake();
    });
  }

  static connect(name: string, url = process.env.IRC_URL ?? URL_DEFAULT): Promise<Client> {
    const ws = new WebSocket(url, "text.ircv3.net");

    return new Promise((resolve, reject) => {
      ws.addEventListener("open", () => resolve(new Client(name, ws)));
      ws.addEventListener("error", () => reject(new Error(`${name}: connect failed`)));
    });
  }

  get closed(): boolean {
    return this.#closed;
  }

  send(line: string): void {
    if (process.env.VERBOSE) console.log(`${this.name} -> ${line}`);
    this.#ws.send(line);
  }

  // Waits for the next unread line matching `pattern`, consuming everything up to it.
  async expect(pattern: RegExp, timeoutMs = 8000): Promise<string> {
    const deadline = Date.now() + timeoutMs;

    for (;;) {
      for (let index = this.#cursor; index < this.lines.length; index += 1) {
        const line = this.lines[index] ?? "";

        if (pattern.test(line)) {
          this.#cursor = index + 1;

          return line;
        }
      }

      const left = deadline - Date.now();

      if (left <= 0 || this.#closed) {
        throw new Error(`${this.name}: no line matching ${pattern} in:\n  ${this.lines.slice(this.#cursor).join("\n  ")}`);
      }

      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);

        this.#waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  // Unread lines matching `pattern` arriving within `ms`.
  async count(pattern: RegExp, ms: number): Promise<number> {
    await new Promise((resolve) => setTimeout(resolve, ms));

    return this.lines.slice(this.#cursor).filter((line) => pattern.test(line)).length;
  }

  async register(nick: string, caps: readonly string[] = []): Promise<void> {
    this.send("CAP LS 302");
    await this.expect(/ CAP \* LS /);

    if (caps.length > 0) {
      this.send(`CAP REQ :${caps.join(" ")}`);
      await this.expect(/ CAP \* ACK /);
    }

    this.send(`NICK ${nick}`);
    this.send(`USER ${nick} 0 * :${nick} realname`);
    this.send("CAP END");
    await this.expect(/ 001 /);
    await this.expect(/ 376 /);
  }

  close(): void {
    this.#closed = true;
    this.#ws.close();
  }
}

export async function debug(path: string): Promise<string> {
  const base = (process.env.IRC_URL ?? URL_DEFAULT).replace(/^wss:/, "https:").replace(/\/irc$/, "");
  const response = await fetch(`${base}/api/debug/${path}`, { headers: { Authorization: `Bearer ${process.env.DEBUG_TOKEN ?? ""}` } });

  return response.text();
}
