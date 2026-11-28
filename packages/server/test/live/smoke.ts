import { Client } from "./client.ts";

const a = await Client.connect("a");
const nick = `smoke${Math.floor(Math.random() * 1e6)}`;

await a.register(nick, ["server-time"]);

console.log(a.lines.join("\n"));

a.send("PING :hello");

console.log(await a.expect(/PONG/));

a.send("QUIT :bye");

console.log(await a.expect(/^ERROR/));

a.close();
