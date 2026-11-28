export interface ConnectionHandlers {
  readonly onOpen: () => void;
  readonly onLine: (line: string) => void;
  /** `retryIn` is null when we stopped on purpose. */
  readonly onClose: (reason: string, retryIn: number | null) => void;
}

/** The part of WebSocket we use, so tests can pass a fake. */
export interface Socket {
  binaryType: BinaryType;
  readonly readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent<string | ArrayBuffer>) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

export type SocketFactory = (url: string) => Socket;

const MAX_DELAY = 30_000;
const OPEN = 1;

/** Exponential backoff with jitter: 1 s, 2 s, 4 s ... capped at 30 s. */
export function backoff(attempt: number, random: number): number {
  const base = Math.min(MAX_DELAY, 1000 * 2 ** attempt);

  return Math.round(base * (0.75 + random / 2));
}

/** One IRC message per WebSocket frame (IRCv3 WebSocket), reconnecting until stopped. */
export class Connection {
  #socket: Socket | null = null;
  #attempt = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #stopped = true;
  readonly #decoder = new TextDecoder();

  constructor(
    readonly url: string,
    private readonly handlers: ConnectionHandlers,
    private readonly open: SocketFactory,
  ) {}

  start(): void {
    this.#stopped = false;
    this.#connect();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
    this.#socket?.close(1000);
  }

  /** Call once registration succeeds, so the next drop retries quickly. */
  resetBackoff(): void {
    this.#attempt = 0;
  }

  send(line: string): boolean {
    if (this.#socket?.readyState !== OPEN) return false;
    this.#socket.send(line);

    return true;
  }

  #connect(): void {
    let socket: Socket;

    try {
      socket = this.open(this.url);
    } catch (error) {
      this.#retry(error instanceof Error ? error.message : "Invalid server address");

      return;
    }

    this.#socket = socket;
    socket.binaryType = "arraybuffer";
    socket.onopen = () => this.handlers.onOpen();
    socket.onmessage = (event) => {
      const text = event.data instanceof ArrayBuffer ? this.#decoder.decode(event.data) : event.data;

      for (const line of text.split(/\r?\n/)) if (line !== "") this.handlers.onLine(line);
    };

    socket.onclose = (event) => {
      if (this.#socket !== socket) return;
      this.#socket = null;
      this.#retry(event.reason || (event.wasClean ? "Connection closed" : "Connection lost"));
    };
  }

  #retry(reason: string): void {
    if (this.#stopped) {
      this.handlers.onClose(reason, null);

      return;
    }

    const delay = backoff(this.#attempt++, Math.random());
    this.handlers.onClose(reason, delay);
    this.#timer = setTimeout(() => this.#connect(), delay);
  }
}
