# nosplit

IRC on Cloudflare Durable Objects. Every channel and every nick is its own object, so there are no servers to link and nothing to split.

Experimental. It runs, it passes most of the IRC conformance suite, and it has been load tested, but treat it as a research project.

## Connect

| How | Where |
|---|---|
| Any IRC client, plain text | `irc.vaishnav.one`, port 6667 |
| Any IRC client, TLS | the same host and port. TLS is detected from the first bytes. The certificate is self-signed for now. |
| Browser | https://nosplit.wishee.workers.dev (classic irssi look, or the Kumo skin) |
| WebSocket only (IRCv3 WebSocket) | `wss://nosplit.wishee.workers.dev/irc`, subprotocol `text.ircv3.net` |
| Desktop client on a network that only allows HTTPS | `node tools/shim/src/main.ts --listen 127.0.0.1:6667 --url wss://nosplit.wishee.workers.dev/irc`, then connect to `127.0.0.1:6667` |

## How it works

```
 client ──TCP (Spectrum) or wss──► Worker: one Session per connection (transport, registration, caps, rendering)
                                     │ one WebSocket
                                     ▼
                                   Relay (DO, near the client, one of a region's pool)
                                     │ one WebSocket per channel it has members in
                                     ▼
                                   Channel (DO): ordering, modes, members, history in SQLite
                                   Nick (DO): ownership, WHOIS and WHOWAS, MONITOR watchers, DM routing
                                   Account (DO): SASL and registration
                                   Pool (DO): relay topology per region, published to KV
                                   Directory (DO, sharded): LIST, WHO masks, LUSERS
```

- **Transports:** one file each for TCP and wss (`packages/server/src/transport`). Everything above them works with lines and doesn't know which one it has. TLS on the TCP port is terminated in the Worker by `@nosplit/hunter2`, BearSSL compiled to a 58 KB wasm module.
- **Relays:** a channel sends each event once per relay, not once per member. Relays fan out to their local sessions and keep a read replica of each linked channel, so NAMES, WHO and TOPIC don't touch the channel object.
- **Scale-out:** relays report load to Pool, which grows a region's relay group through durability's topology. Sessions read the published group from KV through an isolate cache.
- **Restarts and deploys:** sessions reattach to relays and relays to channels without JOIN or PART noise, replaying missed events by sequence number. An object that sees newer code restarts onto it.

## Spec coverage

Measured with [irctest](https://github.com/progval/irctest) against a deployed Worker, using irctest's "important" selection (`tools/irctest/important.json`: RFC 1459, RFC 2812, Modern, and the IRCv3 capabilities nosplit implements; skips count as failures).

| Server | Important tests passed |
|---|---|
| nosplit | 92.5% (245 of 265) |
| Ergo, the reference server | 89.8% (238 of 265) |

Commands: registration with CAP 302, NICK, USER, PING, QUIT, JOIN, PART, TOPIC, NAMES, LIST with ELIST, INVITE, KICK, MODE (channel `beI k l Cimnpstu` and `ov`, user `iow`; `+u` is auditorium mode for very large channels), PRIVMSG, NOTICE, TAGMSG, STATUSMSG, WHO with WHOX, WHOIS, WHOWAS, USERHOST, ISON, AWAY, LUSERS, MOTD, VERSION, TIME, ADMIN, INFO, LINKS, HELP, MONITOR, SETNAME, OPER, KILL, WALLOPS, AUTHENTICATE, REGISTER, CHATHISTORY, and a built-in NickServ.

IRCv3: cap-notify, message-tags, server-time, echo-message, batch, labeled-response, multi-prefix, userhost-in-names, extended-join, away-notify, account-notify, account-tag, setname, invite-notify, sasl (PLAIN), draft/account-registration, draft/chathistory, draft/no-implicit-names, standard replies, UTF8ONLY.

## Scale

Measured with `tools/excessflood`: bots in swarms across 6 regions, over a service binding to a deployed Worker, with joins paced like real arrivals.

| What | Result | Conditions |
|---|---|---|
| Concurrent sessions | 50,000, 0.00% message loss, delivery p50 57 ms, p99 125 ms | channels of 10, one message per bot every 30 s, 11 minute ramp, 126 relays |
| Biggest channel | 49,902 members, delivery p99 332 ms at 1 msg/s, 491 ms at 10 msg/s | `+u` auditorium mode |
| Big channel without `+u` | 10,000 members | joins paced over 5 minutes; presence lines grow with members squared (51 million at 10,000) |
| Deliveries into one channel | 500,000 a second clean | 50,000 members at 10 msg/s |
| Network-wide messages | 20,000 a second (180,000 deliveries a second) clean | 20,000 users |
| Direct messages across relays | 20,000 a second clean | 10,000 users |
| Registration | p50 445 ms (US East) to 882 ms (Oceania), p99 1.2 s | at 50,000 users |

In the largest runs, 1-1.3% of bots lost their WebSocket in two US colos (IAD and EWR) after 17-85 s without traffic, with plain `fetch` too and with nothing logged on either end. A client PING every 15 s prevents it, so the load generator now sends one. Whether idle real clients there hit it before the server's 90 s PING hasn't been checked.

## Verification

Correctness is checked the way Anthropic described checking its Rust rewrite of the Messages API: an independent suite, plus a reference implementation as an oracle.

- `tools/irctest`: runs irctest against any host and port, and writes per-file and per-test summaries. irctest is never edited.
- `tools/differ`: runs the same client sessions, hand-written and seeded random ones, against Ergo and nosplit. It normalises what's legitimately nondeterministic, and groups the remaining differences by fingerprint (the first differing reply). Deliberate differences are listed with reasons in `tools/differ/allowlist.json`.
- `tools/excessflood`: a load generator Worker. Swarms of bots placed in all regions over a service binding measure registration, join and delivery latency, and loss.
- Unit and in-process network tests: `npx vitest run` (about 400 tests).

## Layout

| Path | What |
|---|---|
| `packages/protocol` | IRC lines, tags, casemapping, masks, modes, numerics, ISUPPORT, formatting. Browser-safe. |
| `packages/server` | The Worker: transports, sessions, commands, and the Durable Objects |
| `packages/hunter2` | TLS termination for Workers sockets (BearSSL in wasm) |
| `apps/web` | The web client: Classic (irssi) and Kumo skins |
| `tools/shim` | Local TCP to wss bridge |
| `tools/irctest`, `tools/differ` | Conformance and differential testing |
| `tools/excessflood` | Load testing |
| `tools/oxlint/anti-slop` | Lint rules (from dmmulroy/anti-slop) |

## Develop

```sh
npm install
npm run check          # tsc in every workspace
npx oxlint             # lint, all anti-slop rules at error
npx vitest run         # unit and in-process network tests
npm run deploy         # build the web app, deploy the Worker
```

Deploying needs a Cloudflare account and the secrets `DEBUG_TOKEN` and `CLOAK_KEY`. Optional secrets: `NOSPLIT_OPERS` (operators), `TLS_CERT_CHAIN` and `TLS_KEY` (TLS on the TCP port), and `LOADTEST_TOKEN` (load test placement). Raw TCP needs a Spectrum application with the Worker as its origin.

## Limits

- TLS on the TCP port uses a self-signed certificate until a DNS-01 certificate is set up.
- Without Spectrum Enterprise there is one TCP port per zone, so plain text and TLS share 6667.
- One channel's messages are ordered by one object, so a single channel tops out around the soft limit of 1,000 requests a second.
- Durable Objects keep running old code for a while after a deploy. Wire changes must be additive.

## Licence

MIT. BearSSL is MIT. The anti-slop lint rules are MIT (see `tools/oxlint/anti-slop/LICENSE`).
