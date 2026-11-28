# excessflood

Load tester for nosplit. A Worker (`src/index.ts`) with a `Conductor` DO that starts `Swarm` DOs across the 9 location hints. Each swarm runs many IRC bots, one WebSocket each. Measured limits are in `docs/notes/flood.md`.

```sh
# deploy (token lives in .dev.vars, gitignored)
cd tools/excessflood && npx wrangler deploy   # first deploy of a fresh Worker: add --secrets-file .dev.vars

# run a plan: polls, prints a live table, writes results/<label>.json and .md
node tools/excessflood/src/driver.ts tools/excessflood/plans/dev-500.json
```

Endpoints (Bearer `FLOOD_TOKEN`): `POST /run` with a plan, `GET /status`, `POST /stop`.

Plan fields (see `src/plan.ts` and `plans/`):

- `via`: `fetch` dials `target` over the public internet, but a DO can hold only 8 of those sockets, so use `botsPerSwarm` 8 or less. `binding` goes through the `TARGET` service binding in `wrangler.jsonc`; edit `services[0].service` to switch targets and redeploy. In this mode `target`'s host is ignored.
- `channels`: every bot joins one small channel of `smallSize`. Bot `i` also joins big channel `k` when `(i + k) % bigEvery == 0`.
- `rate.small`, `rate.big`: messages per second per bot. Big messages rotate over the bot's big channels.
- `warmupS` (connect and join), `durationS` (send), `drainS` (in-flight deliveries).
- `ramp`: the driver runs `start, start+step, ... max` bots and stops at the first step over `maxErrorRate`, `maxP99Ms` or `maxLoss`.

Loss is `1 - received / expected`, with expected = sum over channels of `sent * (joined members - 1)`. Error rate counts every error and unexpected disconnect, divided by bots.

`mock/` is a stateless IRC stand-in for testing swarm capacity without load on a server: `npx wrangler deploy -c mock/wrangler.jsonc`.
