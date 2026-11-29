import { ERR, fold, isValidNick, RPL } from "@nosplit/protocol";
import { match, P } from "ts-pattern";

import type { Context } from "../../session/core/context.ts";
import { MONITOR_LIMIT, NICKLEN } from "../../shared/irc/limits.ts";
import type { User } from "../../wire/events.ts";
import { RequestKind } from "../../wire/frames.ts";
import type { Command } from "../command.ts";

export const MonitorSubcommand = { Add: "+", Remove: "-", Clear: "C", List: "L", Status: "S" } as const;

export type MonitorSubcommand = (typeof MonitorSubcommand)[keyof typeof MonitorSubcommand];

// Room for the comma list in one numeric after ":server 730 nick :".
const LIST_BYTES = 400;

// Comma lists of at most LIST_BYTES, one numeric each.
function lists(ctx: Context, code: string, items: readonly string[]): void {
  let chunk: string[] = [];

  for (const item of items) {
    if (chunk.length > 0 && chunk.join(",").length + item.length + 1 > LIST_BYTES) {
      ctx.numeric(code, chunk.join(","));
      chunk = [];
    }

    chunk.push(item);
  }

  if (chunk.length > 0) ctx.numeric(code, chunk.join(","));
}

// 730 for the nicks online now, 731 for the rest.
async function status(ctx: Context, nicks: readonly string[]): Promise<void> {
  if (nicks.length === 0) return;

  const { online } = await ctx.request(RequestKind.Monitor, { add: nicks, remove: [] });
  const up = online.map((user: User) => user.nick);
  const folded = new Set(up.map((nick) => fold(nick)));

  lists(ctx, RPL.MONONLINE, up);
  lists(ctx, RPL.MONOFFLINE, nicks.filter((nick) => !folded.has(fold(nick))));
}

// https://ircv3.net/specs/extensions/monitor. Watches live on each nick's Nick object; this session keeps its list.
export const commands: readonly Command[] = [
  {
    name: "MONITOR",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const watched = ctx.state.monitor;
      const sub = (msg.params[0] ?? "").toUpperCase();
      const targets = (msg.params[1] ?? "").split(",").filter((nick) => nick !== "");

      // The client's subcommand: an unknown one is ignored.
      await match(sub)
        .with(MonitorSubcommand.Add, async () => {
          const added: string[] = [];

          for (const [index, nick] of targets.entries()) {
            if (!isValidNick(nick, NICKLEN)) {
              ctx.numeric(ERR.ERRONEUSNICKNAME, nick, "Erroneous nickname");
              continue;
            }

            if (!watched.has(fold(nick)) && watched.size >= MONITOR_LIMIT) {
              ctx.numeric(ERR.MONLISTFULL, String(MONITOR_LIMIT), targets.slice(index).join(","), "Monitor list is full.");
              break;
            }

            watched.set(fold(nick), nick);
            added.push(nick);
          }

          await status(ctx, added);
        })
        .with(P.union(MonitorSubcommand.Remove, MonitorSubcommand.Clear), async (removing) => {
          const removed = removing === MonitorSubcommand.Clear ? [...watched.keys()] : targets.map((nick) => fold(nick)).filter((nick) => watched.has(nick));

          for (const nick of removed) watched.delete(nick);

          if (removed.length > 0) await ctx.request(RequestKind.Monitor, { add: [], remove: removed });
        })
        .with(MonitorSubcommand.List, () => {
          lists(ctx, RPL.MONLIST, [...watched.values()]);
          ctx.numeric(RPL.ENDOFMONLIST, "End of MONITOR list");
        })
        .with(MonitorSubcommand.Status, () => status(ctx, [...watched.values()]))
        .otherwise(() => undefined);
    },
  },
];
