# nosplit

IRC on Cloudflare Durable Objects. Every channel and nick is its own object, so there are no server links and nothing
to split. An experiment.

## Connect

- **Browser:** https://irc.vaishnav.one (irssi look; `/skin` switches to a Kumo GUI)
- **IRC client:** `nosplit.vaishnav.one:6667`, plain text or TLS on the same port (self-signed for now)
- **WebSocket:** `wss://irc.vaishnav.one/irc`, subprotocol `text.ircv3.net`
- **HTTPS-only network:** `node tools/shim/src/main.ts --listen 127.0.0.1:6667 --url wss://irc.vaishnav.one/irc`

## How it works

- Each connection is a session in the Worker, over TCP or WebSocket.
- Sessions talk to a relay Durable Object in their region. Relays scale out per region.
- Relays link to one Durable Object per channel. A channel sends each event once per relay, not once per member.
- Relays keep a copy of each channel, so NAMES and WHO answer locally.
- TLS on the TCP port is terminated in the Worker by [`hunter2`](packages/hunter2), BearSSL in WebAssembly.
- Deploys don't drop anyone: objects pick up new code when they hibernate, and restart only on a wire version bump.

## Numbers

| | |
| --- | --- |
| irctest, important set | 92.5% (Ergo: 89.8%) |
| Concurrent sessions | 50,000, no message loss, delivery p99 125 ms |
| Biggest channel | 49,902 members, with auditorium mode (`+u`) |
| Throughput | 20,000 messages a second network-wide, 500,000 deliveries a second into one channel |

Load tests ran from six regions with [`excessflood`](tools/excessflood). [`differ`](tools/differ) replays the same
client sessions against Ergo.

## Develop

```sh
npm run check   # type-check every workspace
npm run lint    # oxlint with the anti-slop rules
npm test        # unit and in-process network tests
npm run deploy  # build the web app and deploy the Worker
```

- **Required secrets:** `DEBUG_TOKEN`, `CLOAK_KEY`.
- **Optional secrets:** `NOSPLIT_OPERS`, `TLS_CERT_CHAIN`, `TLS_KEY`, `LOADTEST_TOKEN`.
- **Raw TCP:** needs a Spectrum application with the Worker as its origin.

| Path | What |
| --- | --- |
| [`packages/server`](packages/server) | The Worker: transports, sessions, commands, Durable Objects |
| [`packages/protocol`](packages/protocol) | IRC lines, modes, masks, numerics, formatting |
| [`packages/hunter2`](packages/hunter2) | TLS for Workers sockets |
| [`apps/web`](apps/web) | The web client |
| [`tools`](tools) | Shim, irctest runner, differ, load tester, lint rules |

## License

MIT. BearSSL ([notice](packages/hunter2/LICENSE.bearssl)), Ergo's config ([notice](tools/differ/ergo/LICENSE.ergo))
and the [anti-slop rules](tools/oxlint/anti-slop) are MIT too. The parser test fixtures are CC0.
