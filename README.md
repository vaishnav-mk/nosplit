# nosplit

IRC on Cloudflare Durable Objects. Every channel and every nick is its own object, so there are no servers to link
and nothing to split.

This is an experiment.

| Client | Address |
| --- | --- |
| Any IRC client | `nosplit.vaishnav.one:6667`, plain text or TLS on the same port (self-signed certificate for now) |
| Browser | https://irc.vaishnav.one, in an irssi look or Cloudflare's Kumo |
| WebSocket | `wss://irc.vaishnav.one/irc`, subprotocol `text.ircv3.net` |

On a network that only allows HTTPS, the shim gives a desktop client a local port:

```sh
node tools/shim/src/main.ts --listen 127.0.0.1:6667 --url wss://irc.vaishnav.one/irc
```

## How it works

Each connection is a session in the Worker, behind a transport that hides TCP versus wss. Sessions talk to a relay
Durable Object in their region. Relays link to the channels their sessions are in, keep a copy of each one for NAMES and
WHO, and fan its events out. So a channel sends each event once per relay, not once per member. Relays scale out per
region through a topology published to KV. Deploys don't restart objects: code updates wait until an object
hibernates (up to a day), and objects restart only when the wire protocol version goes up. TLS on the TCP port is
terminated in the Worker by [`hunter2`](packages/hunter2), BearSSL compiled to WebAssembly.

## Numbers

| | |
| --- | --- |
| irctest, important selection | 92.5% (Ergo, the reference server: 89.8%) |
| Concurrent sessions | 50,000, no message loss, delivery p99 125 ms |
| Biggest channel | 49,902 members, in auditorium mode (`+u`) |
| Messages | 20,000 a second network-wide, 500,000 deliveries a second into one channel |

Load tests ran from six regions with [`excessflood`](tools/excessflood). irctest runs against a deployed Worker
through the shim, and [`differ`](tools/differ) compares the same client sessions against Ergo.

## Develop

`npm run check` type-checks every workspace, `npx oxlint` lints with all anti-slop rules, `npx vitest run` runs the
unit and in-process network tests, and `npm run deploy` builds the web app and deploys the Worker. It needs the secrets
`DEBUG_TOKEN` and `CLOAK_KEY`. `NOSPLIT_OPERS`, `TLS_CERT_CHAIN`, `TLS_KEY` and `LOADTEST_TOKEN` are optional. Raw TCP
needs a Spectrum application with the Worker as its origin.

| Path | What |
| --- | --- |
| [`packages/server`](packages/server) | The Worker: transports, sessions, commands, Durable Objects |
| [`packages/protocol`](packages/protocol) | IRC lines, modes, masks, numerics, formatting |
| [`packages/hunter2`](packages/hunter2) | TLS for Workers sockets |
| [`apps/web`](apps/web) | The web client |
| [`tools`](tools) | The shim, irctest runner, differ, load tester and lint rules |

## License

MIT. BearSSL (`packages/hunter2/LICENSE.bearssl`), Ergo's config (`tools/differ/ergo/LICENSE.ergo`) and the anti-slop
rules (`tools/oxlint/anti-slop`) are MIT too; the parser test fixtures are CC0.
