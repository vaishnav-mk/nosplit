# excessflood

Load tester for nosplit. A Worker (`src/index.ts`) with a `Conductor` DO that starts `Squad` DOs (up to 50 swarms of one region each), which start `Swarm` DOs across the location hints. Each swarm runs many IRC bots, one WebSocket each. A status poll fans out conductor -> squads -> swarms, and each squad answers with one merged `SwarmStats` per region (`src/merge.ts`), so 2,000 swarms poll fine. Measured limits are in `docs/notes/flood.md` and `docs/notes/limits.md`.

```sh
# deploy (FLOOD_TOKEN, LOADTEST_TOKEN_NOSPLIT, LOADTEST_TOKEN_DEV_LIMITS live in .dev.vars, gitignored)
cd tools/excessflood && npx wrangler deploy   # first deploy of a fresh Worker: add --secrets-file .dev.vars

# run a plan: polls, prints a live table, writes results/<label>.json and .md
node tools/excessflood/src/driver.ts tools/excessflood/plans/dev-500.json
```

Endpoints (Bearer `FLOOD_TOKEN`): `POST /run` with a plan, `GET /status`, `POST /stop`.

Plan fields (see `src/plan.ts` and `plans/`):

- `target`: `nosplit-dev-limits` (default), `nosplit` (production) or `excessflood-mock`. Each has a service binding in `wrangler.jsonc` (`DEV_LIMITS`, `NOSPLIT`, `MOCK`), so switching needs no redeploy. Production must be written out, `"target": "nosplit"`, and the driver prints a warning before it starts.
- `via`: `binding` (use this) calls the target's service binding. `fetch` dials `https://<target>.wishee.workers.dev/irc` over the public internet, but a DO can hold only 8 of those sockets, so use `botsPerSwarm` 8 or less.
- Binding calls carry no `request.cf`, so nosplit can't tell where a bot is. Each bot sends `X-Loadtest-Token` and `X-Loadtest-Region: <its swarm's region>`, and nosplit places it in that region. The token is the target's own `LOADTEST_TOKEN`, held here as `LOADTEST_TOKEN_NOSPLIT` (from `~/.config/nosplit/loadtest-token`) and `LOADTEST_TOKEN_DEV_LIMITS` (from `~/.config/nosplit/dev-limits.json`). A wrong token puts every bot in nosplit's fallback region (enam).
- `keepaliveS` (default 15): each bot PINGs every this many seconds. Idle sockets from IAD/EWR swarms die with 1006 after 17-85 s (`docs/notes/flood.md`); `0` turns PINGs off to reproduce that.
- `reconnects` (default 3): redials per bot after an unexpected close, with 1, 2, 4 s backoff plus jitter, until the send window ends. A bot back in all its channels counts as `reconnected`. Every drop still counts in `disconnects` (shown as `drops`), and the error rate is errors plus drops minus reconnected, per bot. Missed deliveries during the gap still count as loss.
- `connectConcurrency` bots dial at once per swarm; `dialEveryMs` pauses between those batches. Leave it 0 only to test join storms: every big-channel member joining within seconds costs O(members^2) JOIN deliveries (see `docs/notes/scale.md`).
- `channels`: every bot joins one small channel of `smallSize`. Bot `i` also joins big channel `k` when `(i + k) % bigEvery == 0`.
- `channels.smallSize: 0` skips small channels. `channels.name` names big channels `#<name>-b<k>` instead of a fresh `#xf-<tag>-b<k>`, so `src/op.ts` can create one and set modes first: `node tools/excessflood/src/op.ts wss://host/irc '#aud-b0' +u` holds ops in it until killed.
- `rate.small`, `rate.big`: messages per second per bot. Big messages rotate over the bot's big channels. `rate.dm`: DMs per second per bot, to 8 other bots.
- `rateSteps`: rate multipliers over equal parts of the send window (`[1, 10, 50]`); latency pairs are keyed by step (`x10 weur>apac`). `latencyByChannel` keys them by channel too.
- Swarms start dialing at a random offset within `dialEveryMs`, and keep their final snapshot in storage after a run, so the last poll still sees evicted swarms.
- `warmupS` (connect and join), `durationS` (send), `drainS` (in-flight deliveries).
- `ramp`: the driver runs `start, start+step, ... max` bots and stops at the first step over `maxErrorRate`, `maxP99Ms` or `maxLoss`.

Results also carry `drops`: up to 500 per region of `{ at, openMs, swarm, colo, isolate }`, one per unexpected close, for telling per-colo, per-swarm and per-isolate deaths apart.

Loss is `1 - received / expected`, with expected = sum over channels of `sent * (joined members - 1)`. Error rate counts every error and unexpected disconnect that did not reconnect, divided by bots.

Results (`results/<label>.md`) also break register and join time down per bot region.

## Plans

| plan | what |
|---|---|
| `scale-500.json` | the wave-1 `dev-500` shape on `nosplit-dev-scale`: 500 bots, 9 regions, one 500-member channel plus 50 of 10 |
| `scale-ramp.json` | 1,000 to 5,000 bots in 3 regions, paced dialing (one bot per swarm every 1.5 s), one big channel (a third of the bots, up to 1,667) plus channels of 10. Exercises relay scale-out: 1,667 bots per region needs 5 relays at the 500 target |
| `exp-relay-weur-1000.json`, `exp-joinstorm-weur-500.json` | one region, everyone in one channel, unpaced: join storms |
| `flood2-*.json` | 1006 probes: enam, 1,000 bots, slow (`-slow`) or burst (`-burst`) dialing, with PINGs off or every 20 s (`-ka20`), traffic from 15 s (`-busy`), fetch mode (`-400-fetch`); `flood2-smoke-200` is a 200-bot dev smoke |
| `prod-smoke-20.json` | 20 bots on production for 60 s, to check the `nosplit` binding and token |
| `limits-*.json` | the limits agent's runs: sessions 5k-50k, big channel (`big-*` normal, `aud-*` with `+u`), one channel's message rate (`chan-rate*`), network-wide messages (`net-20k`), DMs (`dm-10k`), region matrix (`mx-setup` then `mx`), enam 1006 probes. Numbers in `docs/notes/limits.md` |
| `big-ramp.json` | the production ramp for the next wave: 1,000 to 20,000 in steps of 1,000. It already says `"target": "nosplit"`. Before running it: add `"dialEveryMs"` so a step connects over most of `warmupS`, keep `botsPerSwarm` at 100 or below (the swarm budget is ~3,000 frames/s, and a nosplit isolate hosting one swarm's sessions was load-shed at 25-100 sessions during a join storm) |

`mock/` is a stateless IRC stand-in for testing swarm capacity without load on a server: `npx wrangler deploy -c mock/wrangler.jsonc`, then `"target": "excessflood-mock"`.

Plans from before targets became a field (`dev-*`, `scale-*`, `exp-*`) named `nosplit-dev-core` or `nosplit-dev-scale` but ran over whatever `TARGET` pointed at; they now say `nosplit-dev-limits`.
