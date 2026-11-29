# Ergo oracle config

`ircd.yaml` is `/ircd-bin/default.yaml` from `ghcr.io/ergochat/ergo:stable` (image revision 63c743a70644f0f19109508ade8580bf37f7d23d, built 2026-08-05), with these edits and nothing else. Ergo is MIT licensed: see `LICENSE.ergo`.

| Key | Default | Here | Why |
|---|---|---|---|
| `server.name` | `ergo.test` | `My.Little.Server` | irctest hardcodes this name (or `*`) in expected WHO 352, WHOWAS 314 and TIME 391 params. Cost 13 failures with the default. |
| `server.coerce-ident` | `~u` | unset | With it every ident becomes `~u`; irctest checks the USER ident in WHO/WHOIS/WHOWAS. Cost about 20 failures. |
| `accounts.default-user-modes` | `+i` | unset | Policy, not protocol: nosplit sets no default user modes. With `+i`, every differ client's first diff was Ergo's unsolicited `221 +i`, which masked everything after it, and `MODE <nick>` replies differed too. |
| `server.ip-limits.count` | true | false | Docker NAT makes every test client the same IP (the bridge gateway), so the 16 concurrent limit trips in irctest. |
| `server.ip-limits.throttle` | true | false | Same: 32 connections per 10 minutes is a few seconds of irctest. |
| `fakelag.enabled` | true | false | irctest and the differ send bursts; fakelag delays replies past irctest's 1 s socket timeout. irctest's own Ergo config disables it too. |
| `opers.operuser` | absent | added, class server-admin, password `operpassword` | irctest opers up with `OPER operuser operpassword`. Hash copied from irctest's Ergo controller. |
| `server.listeners.":8097"` | commented out | `websocket: true` | Lets `tools/shim` be validated against the oracle (irctest through the shim vs direct). |
| `languages.path` | `languages` | `/ircd-bin/languages` | The image's `run.sh` does this rewrite itself when it generates a config; we mount ours instead. |

Start: `tools/differ/ergo/start.sh [name] [port] [ws-port]` (defaults `nosplit-oracle`, 16667, 18667). Both bind 127.0.0.1 only.
