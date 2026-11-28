import type { Socket } from "node:net";

import { LineSplitter, MAX_PENDING_BYTES, frameFor, frameToLine } from "./lines.ts";

export const SUBPROTOCOL = "text.ircv3.net";

export interface BridgeConfig {
  readonly url: string;
  readonly id: number;
  readonly log: (line: string) => void;
}

type Frame = string | Uint8Array<ArrayBuffer>;

const looseDecoder = new TextDecoder("utf-8");

// Bridges one TCP client to its own WebSocket. Logs exactly one line when both sides are done.
export function bridge(socket: Socket, config: BridgeConfig): void {
  const started = Date.now();
  const peer = `${socket.remoteAddress ?? "?"}:${socket.remotePort ?? "?"}`;
  const splitter = new LineSplitter();
  const queue: Frame[] = [];
  const ws = new WebSocket(config.url, SUBPROTOCOL);
  ws.binaryType = "arraybuffer";

  let linesUp = 0;
  let linesDown = 0;
  let closedBy = "";
  let opened = false;
  let clientEnded = false;
  let wsError = "";
  let done = false;

  const finish = (code: number, reason: string): void => {
    if (done) {
      return;
    }

    done = true;
    const ms = Date.now() - started;
    const detail = [`ws=${code}`, reason === "" ? "" : `reason=${JSON.stringify(reason)}`, wsError === "" ? "" : `error=${JSON.stringify(wsError)}`];
    config.log(`#${config.id} ${peer} up=${linesUp} down=${linesDown} ${ms}ms closed-by=${closedBy} protocol=${ws.protocol === "" ? "-" : ws.protocol} ${detail.join(" ").trim()}`);
  };

  const send = (frame: Frame): void => {
    linesUp += 1;

    if (opened) {
      ws.send(frame);
    } else {
      queue.push(frame);
    }
  };

  ws.addEventListener("open", () => {
    opened = true;

    for (const frame of queue.splice(0)) {
      ws.send(frame);
    }

    if (clientEnded) {
      ws.close(1000);
    }
  });

  ws.addEventListener("message", (event) => {
    const frame = event.data instanceof ArrayBuffer ? looseDecoder.decode(event.data) : String(event.data);
    linesDown += 1;
    socket.write(frameToLine(frame));
  });

  ws.addEventListener("error", (event) => {
    wsError = event instanceof ErrorEvent ? String(event.message) : event.type;
  });

  ws.addEventListener("close", (event) => {
    closedBy ||= "server";

    if (!opened && !socket.destroyed) {
      socket.write(`ERROR :shim: websocket failed (${event.code}${wsError === "" ? "" : `, ${wsError}`})\r\n`);
    }

    socket.end();
    finish(event.code, event.reason);
  });

  socket.on("data", (chunk) => {
    for (const line of splitter.push(chunk)) {
      send(frameFor(line));
    }

    if (splitter.pendingBytes > MAX_PENDING_BYTES) {
      closedBy ||= "shim (line too long)";
      socket.destroy();
      ws.close(1009, "line too long");
    }
  });

  // A client may write QUIT and half-close before the WebSocket opens; deliver it first.
  socket.on("end", () => {
    closedBy ||= "client";
    clientEnded = true;

    if (opened) {
      ws.close(1000);
    }
  });

  socket.on("error", (error) => {
    closedBy ||= `client (${error.message})`;
  });

  socket.on("close", () => {
    closedBy ||= "client";

    if (ws.readyState === WebSocket.OPEN || (ws.readyState === WebSocket.CONNECTING && !clientEnded)) {
      ws.close(1000);
    }
  });
}
