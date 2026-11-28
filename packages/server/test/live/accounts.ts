// Live check of accounts on a dev Worker: REGISTER, SASL PLAIN (chunked), account-notify, extended-join, OPER, KILL.
// IRC_URL=wss://nosplit-dev-accounts.wishee.workers.dev/irc OPER_PASSWORD=... node test/live/accounts.ts
import { Client } from "./client.ts";

const run = Date.now().toString(36);
const account = `acct${run}`;
const password = `pw-${run}-${"x".repeat(280)}`;

async function timed<T>(label: string, work: () => Promise<T>): Promise<T> {
  const started = performance.now();
  const result = await work();

  console.log(`${label}: ${Math.round(performance.now() - started)} ms`);

  return result;
}

const owner = await Client.connect("owner");

await owner.register(account, ["draft/account-registration"]);

owner.send(`REGISTER * * ${password}`);

await timed("REGISTER to 900", () => owner.expect(/ 900 /));

const watcher = await Client.connect("watcher");

await watcher.register(`w${run}`, ["account-notify", "extended-join", "account-tag", "message-tags"]);

watcher.send(`JOIN #acct-${run}`);

await watcher.expect(/ 366 /);

const sasl = await Client.connect("sasl");

sasl.send("CAP LS 302");

await sasl.expect(/ LS .*sasl=PLAIN/);

sasl.send("CAP REQ :sasl");

await sasl.expect(/ ACK /);

sasl.send("AUTHENTICATE PLAIN");

await sasl.expect(/^AUTHENTICATE \+|AUTHENTICATE \+$/);

const encoded = btoa(`\0${account}\0${password}`);

for (let index = 0; index < encoded.length; index += 400) sasl.send(`AUTHENTICATE ${encoded.slice(index, index + 400)}`);

if (encoded.length % 400 === 0) sasl.send("AUTHENTICATE +");

await timed(`SASL PLAIN (${encoded.length} bytes base64) to 903`, () => sasl.expect(/ 903 /));

sasl.send(`NICK s${run}`);

sasl.send("USER s 0 * :s");

sasl.send("CAP END");

await sasl.expect(/ 376 /);

sasl.send(`JOIN #acct-${run}`);

console.log(await watcher.expect(/ JOIN /));

sasl.send(`PRIVMSG #acct-${run} :tagged`);

console.log(await watcher.expect(/PRIVMSG/));

const late = await Client.connect("late");

await late.register(`l${run}`);

late.send(`JOIN #acct-${run}`);

await late.expect(/ 366 /);

await watcher.expect(/ JOIN /);

late.send(`PRIVMSG NickServ :IDENTIFY ${account} wrong`);

console.log(await late.expect(/NOTICE/));

late.send(`PRIVMSG NickServ :IDENTIFY ${account} ${password}`);

await timed("IDENTIFY to 900", () => late.expect(/ 900 /));

console.log(await watcher.expect(/ ACCOUNT /));

if (process.env.OPER_PASSWORD !== undefined) {
  owner.send(`OPER operuser ${process.env.OPER_PASSWORD}`);
  await timed("OPER to 381", () => owner.expect(/ 381 /));
  owner.send(`KILL l${run} :live check`);
  console.log(await late.expect(/KILL/));
  console.log(await watcher.expect(/ QUIT /));
}

for (const client of [owner, watcher, sasl, late]) client.close();
