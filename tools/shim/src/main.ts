import { createServer } from "node:net";
import { parseArgs } from "node:util";

import { bridge } from "./bridge.ts";

const usage = "usage: node tools/shim/src/main.ts --listen 127.0.0.1:6667 --url wss://host/irc";
const { values } = parseArgs({ options: { listen: { type: "string", default: "127.0.0.1:6667" }, url: { type: "string" } } });
const url = values.url ?? "";
const match = /^(?<host>.+):(?<port>\d+)$/u.exec(values.listen);

if (!/^wss?:\/\//u.test(url) || match?.groups === undefined) {
  console.error(usage);
  process.exit(2);
}

const host = (match.groups["host"] ?? "").replace(/^\[(?<v6>.*)\]$/u, "$<v6>");
const port = Number(match.groups["port"]);
const log = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);
let nextId = 1;

const server = createServer({ noDelay: true, allowHalfOpen: true }, (socket) => {
  bridge(socket, { url, id: nextId, log });
  nextId += 1;
});

server.on("error", (error) => {
  console.error(`shim: ${error.message}`);
  process.exit(1);
});

server.listen(port, host, () => log(`shim listening on ${host}:${port} -> ${url}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    process.exit(0);
  });
}
