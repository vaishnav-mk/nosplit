# excessflood

Load tester for nosplit. A conductor Durable Object starts squads, and squads start swarms across the regions. Each
swarm runs IRC bots, one WebSocket each, and status merges back up the tree, so 2,000 swarms report fine.

```sh
cd tools/excessflood && npx wrangler deploy                        # secrets: FLOOD_TOKEN, LOADTEST_TOKEN_*
node tools/excessflood/src/driver.ts tools/excessflood/plans/dev-500.json   # live table, then results/<label>.md
```

Plans (`plans/`, schema in `src/plan.ts`) set bots, bots per swarm, channel layout, message and DM rates, dial pacing,
rate steps and ramps. Notes on the fields that bite:

- `target` defaults to `nosplit-dev-limits`. Production has to be written out (`"target": "nosplit"`), and the driver
  warns before it starts.
- `via: "binding"` uses the target's service binding. `fetch` goes over the internet, and a Durable Object holds only
  8 of those sockets.
- Bots send `X-Loadtest-Token` and `X-Loadtest-Region`, so nosplit places them in their swarm's region.
- `keepaliveS` (15 s) stops idle sockets in IAD and EWR being cut. `reconnects` redials, and drops are still counted.
- Leave `dialEveryMs` at 0 only to test join storms, which cost O(members²) deliveries.

`mock/` is a stateless IRC stand-in for measuring swarm capacity without a server.
