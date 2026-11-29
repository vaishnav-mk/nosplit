// Frame parse cost on the hot paths: node packages/server/test/bench/parse.ts
import { readLinkFrame } from "../../src/objects/channel/ops/failed.ts";
import { readChannelFrame } from "../../src/objects/relay/channels/frames.ts";
import { decodeJson, Invalid, valid } from "../../src/shared/decode.ts";
import { FrameLabelSchema, RelayFrameSchema, RequestLabelSchema, SessionFrameSchema } from "../../src/wire/frames.ts";

const N = 100_000;
const fields = { relay: "relay:apac:0", channel: "#room" };
const from = { nick: "alice", user: "~alice", host: "a1b2c3.cloak", realname: "Alice", account: null };
const event = { kind: "message", id: "01JD7Z9Q4V8M3K2N6P5R7T1W0X", at: 1_764_400_000_000, sid: "s-0123456789", from, command: "PRIVMSG", target: "#room", text: "hello there, how is everyone doing today?", tags: [] };
const privmsg = { kind: "message", from, command: "PRIVMSG", text: event.text, tags: [] };
const join = { kind: "join", name: "#room", user: from, key: null };

function bench(name: string, text: string, parse: (text: string) => boolean): void {
  for (let i = 0; i < 10_000; i += 1) if (!parse(text)) throw new Error(`${name} failed`);

  const started = performance.now();

  for (let i = 0; i < N; i += 1) parse(text);

  console.log(`${name.padEnd(42)} ${(((performance.now() - started) * 1000) / N).toFixed(2)} µs`);
}

const cases = {
  "event, channel -> relay": JSON.stringify({ t: "event", item: { seq: 42, event } }),
  "event, relay -> session": JSON.stringify({ t: "event", channel: "#room", seq: 42, event }),
  "JOIN op, session -> relay": JSON.stringify({ t: "req", id: 7, kind: "op", body: { channel: "#room", op: join } }),
  "PRIVMSG op, session -> relay": JSON.stringify({ t: "req", id: 8, kind: "op", body: { channel: "#room", op: privmsg } }),
  "PRIVMSG op, relay -> channel": JSON.stringify({ t: "op", id: 9, sid: "s-0123456789", op: privmsg }),
};

for (const [name, text] of Object.entries(cases)) bench(`${name}: JSON.parse only`, text, (input) => JSON.parse(input) !== null);

bench("event, channel -> relay: checked", cases["event, channel -> relay"], (input) => {
  const label = decodeJson(FrameLabelSchema, input, Invalid.Frame, fields);

  return label !== null && readChannelFrame(label, fields) !== null;
});

bench("event, relay -> session: checked", cases["event, relay -> session"], (input) => {
  const label = decodeJson(FrameLabelSchema, input, Invalid.Frame, fields);

  return label !== null && valid(RelayFrameSchema, label, Invalid.Frame, fields);
});

for (const name of ["JOIN op, session -> relay", "PRIVMSG op, session -> relay"] as const) {
  bench(`${name}: checked`, cases[name], (input) => {
    const label = decodeJson(RequestLabelSchema, input, Invalid.Frame, fields);

    return label !== null && valid(SessionFrameSchema, label, Invalid.Frame, fields);
  });
}

bench("PRIVMSG op, relay -> channel: checked", cases["PRIVMSG op, relay -> channel"], (input) => readLinkFrame(input, "#room").ok);
