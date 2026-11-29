import { parse } from "@nosplit/protocol";

// Holds ops in a fixed-name big channel (plan channels.name) for a run: creates it, sets its modes, counts traffic.
// usage: node tools/excessflood/src/op.ts wss://host/irc '#aud-b0' +u
const [url = "", channel = "", modes = ""] = process.argv.slice(2);

if (!url.startsWith("ws") || !channel.startsWith("#")) {
  console.error("usage: node tools/excessflood/src/op.ts <wss url> <#channel> [modes]");
  process.exit(2);
}

const ws = new WebSocket(url, "text.ircv3.net");
const seen = new Map<string, number>();
const nick = `op${Date.now().toString(36).slice(-5)}`;

ws.addEventListener("open", () => {
  for (const line of ["CAP REQ :draft/no-implicit-names", `NICK ${nick}`, `USER ${nick} 0 * :excessflood op`, "CAP END"]) ws.send(line);
});

ws.addEventListener("message", (event) => {
  const msg = parse(String(event.data));

  if (msg === null) return;
  seen.set(msg.command, (seen.get(msg.command) ?? 0) + 1);

  if (msg.command === "PING") ws.send(`PONG :${msg.params[0] ?? ""}`);

  if (msg.command === "001") ws.send(`JOIN ${channel}`);

  if (msg.command === "JOIN" && msg.source?.startsWith(`${nick}!`) === true && modes !== "") ws.send(`MODE ${channel} ${modes}`);

  if (msg.command === "MODE" || msg.command === "ERROR" || /^[45]\d\d$/.test(msg.command)) console.log(String(event.data));
});

ws.addEventListener("close", (event) => {
  console.log(`closed ${event.code} ${event.reason}`);
  process.exit(1);
});

setInterval(() => console.log(new Date().toISOString(), JSON.stringify(Object.fromEntries(seen))), 10_000);
