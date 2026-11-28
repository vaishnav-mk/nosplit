import { connect } from "node:net";
import type { Socket } from "node:net";

import { parse } from "@nosplit/protocol";
import type { Message } from "@nosplit/protocol";

import { CLOSED } from "./types.ts";
import type { Recorded, Target } from "./types.ts";

export const SYNC_PREFIX = "differ-sync-";

interface Waiter {
  readonly test: (message: Message) => boolean;
  readonly resolve: (matched: boolean) => void;
}

// One TCP IRC client that records every line it receives, tagged with the current step.
// Server PINGs are answered and our own sync PONGs are swallowed; neither is recorded.
export class Client {
  readonly lines: Recorded[] = [];
  serverName = "";
  step = 0;
  lastActivity = Date.now();
  closed = false;
  private buffer = "";
  private waiters: Waiter[] = [];
  private readonly socket: Socket;

  private constructor(socket: Socket) {
    this.socket = socket;
    socket.setEncoding("utf8");
    socket.setNoDelay(true);
    socket.on("data", (chunk: string) => this.onData(chunk));
    socket.on("error", () => socket.destroy());
    socket.on("close", () => this.onClose());
  }

  static open(target: Target, timeoutMs: number): Promise<Client> {
    return new Promise((resolve, reject) => {
      const socket = connect(target.port, target.host);

      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error(`connect to ${target.host}:${target.port} timed out`));
      }, timeoutMs);

      socket.once("connect", () => {
        clearTimeout(timer);
        resolve(new Client(socket));
      });
      socket.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  send(line: string): void {
    if (!this.closed) {
      this.socket.write(`${line}\r\n`);
    }
  }

  // Resolves true on the first future message matching `test`, false on timeout or close.
  waitFor(test: (message: Message) => boolean, timeoutMs: number): Promise<boolean> {
    if (this.closed) {
      return Promise.resolve(false);
    }

    return new Promise((resolve) => {
      const waiter: Waiter = {
        test,
        resolve: (matched) => {
          clearTimeout(timer);
          this.waiters = this.waiters.filter((other) => other !== waiter);
          resolve(matched);
        },
      };

      const timer = setTimeout(() => waiter.resolve(false), timeoutMs);
      this.waiters.push(waiter);
    });
  }

  sync(token: string, timeoutMs: number): Promise<boolean> {
    const done = this.waitFor((message) => message.command === "PONG" && message.params.includes(token), timeoutMs);
    this.send(`PING ${token}`);

    return done;
  }

  // Our own close at the end of a scenario is not recorded.
  close(): void {
    this.closed = true;
    this.socket.destroy();
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    const parts = this.buffer.split(/\r?\n/u);
    this.buffer = parts.pop() ?? "";

    for (const line of parts.values().filter((part) => part !== "")) {
      this.onLine(line);
    }
  }

  private onLine(line: string): void {
    this.lastActivity = Date.now();
    const message = parse(line);

    if (message?.command === "PING") {
      this.send(`PONG :${message.params.at(-1) ?? ""}`);

      return;
    }

    const isSync = message?.command === "PONG" && message.params.some((param) => param.startsWith(SYNC_PREFIX));

    if (!isSync) {
      this.lines.push({ step: this.step, line });
    }

    if (message?.command === "001" && message.source !== null) {
      this.serverName = message.source;
    }

    if (message !== null) {
      for (const waiter of this.waiters.filter((candidate) => candidate.test(message))) {
        waiter.resolve(true);
      }
    }
  }

  private onClose(): void {
    if (this.closed) {
      return;
    }

    this.closed = true;
    this.lines.push({ step: this.step, line: CLOSED });

    for (const waiter of this.waiters.slice()) {
      waiter.resolve(false);
    }
  }
}
