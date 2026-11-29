import { message, type Message } from "@nosplit/protocol";
import { match, P } from "ts-pattern";

import { StandardReply, type Context } from "../../session/core/context.ts";
import { batched, withTag } from "../../session/output/batch.ts";
import { renderEvent } from "../../session/output/render.ts";
import { isChannel } from "../../session/output/renderers.ts";
import { CHATHISTORY_LIMIT } from "../../shared/irc/limits.ts";
import { RequestKind } from "../../wire/frames.ts";
import { HistoryKind, type HistoryBound, type HistoryQuery } from "../../wire/ircv3.ts";
import { OpKind } from "../../wire/ops.ts";
import type { Command } from "../command.ts";

export const HistorySubcommand = { Latest: "LATEST", Before: "BEFORE", After: "AFTER", Around: "AROUND", Between: "BETWEEN", Targets: "TARGETS" } as const;

export type HistorySubcommand = (typeof HistorySubcommand)[keyof typeof HistorySubcommand];

type QuerySubcommand = Exclude<HistorySubcommand, typeof HistorySubcommand.Targets>;

// "msgid=<id>", "timestamp=<ISO 8601>", or null when it is neither.
function parseBound(raw: string): HistoryBound | null {
  if (raw.startsWith("msgid=") && raw.length > 6) return { msgid: raw.slice(6) };

  const at = raw.startsWith("timestamp=") ? Date.parse(raw.slice(10)) : Number.NaN;

  return Number.isNaN(at) ? null : { at };
}

function parseLimit(raw: string): number | null {
  const limit = /^\d+$/.test(raw) ? Number(raw) : 0;

  return limit > 0 ? Math.min(limit, CHATHISTORY_LIMIT) : null;
}

// The query a subcommand's params describe (after the target), or null when they don't parse.
function parseQuery(sub: QuerySubcommand, params: readonly string[]): HistoryQuery | null {
  const [first = "", second = "", third = ""] = params;
  const bound = parseBound(first);
  const limit = parseLimit(sub === HistorySubcommand.Between ? third : second);

  if (limit === null) return null;

  return match(sub)
    .with(HistorySubcommand.Between, () => {
      const to = parseBound(second);

      return bound === null || to === null ? null : { kind: HistoryKind.Between, from: bound, to, limit };
    })
    .with(HistorySubcommand.Latest, () => (first === "*" ? { kind: HistoryKind.Latest, after: null, limit } : bound && { kind: HistoryKind.Latest, after: bound, limit }))
    .with(HistorySubcommand.Before, () => bound && { kind: HistoryKind.Before, bound, limit })
    .with(HistorySubcommand.After, () => bound && { kind: HistoryKind.After, bound, limit })
    .with(HistorySubcommand.Around, () => bound && { kind: HistoryKind.Around, bound, limit })
    .exhaustive();
}

// TARGETS: joined channels whose latest message falls between two times, oldest first.
async function targets(ctx: Context, params: readonly string[]): Promise<void> {
  const [from, to] = [parseBound(params[0] ?? ""), parseBound(params[1] ?? "")];
  const limit = parseLimit(params[2] ?? "");

  if (from === null || !("at" in from) || to === null || !("at" in to) || limit === null) {
    ctx.standard(StandardReply.Fail, "CHATHISTORY", "INVALID_PARAMS", HistorySubcommand.Targets, "Invalid parameters");

    return;
  }

  const [low, high] = from.at < to.at ? [from.at, to.at] : [to.at, from.at];

  const latest = await Promise.all(
    [...ctx.state.channels.values()].map(async ({ name }) => {
      const reply = await ctx.request(RequestKind.Op, { channel: name, op: { kind: OpKind.History, query: { kind: HistoryKind.Latest, after: null, limit: 1 } } });

      return { name, at: reply.ok ? (reply.replay[0]?.event.at ?? 0) : 0 };
    }),
  );

  const lines = latest
    .filter(({ at }) => at > low && at < high)
    .toSorted((a, b) => a.at - b.at)
    .slice(0, limit)
    .map(({ name, at }) => message("CHATHISTORY", [HistorySubcommand.Targets, name, new Date(at).toISOString()], ctx.server.name));

  for (const line of batched(ctx.view, "draft/chathistory-targets", [], lines)) ctx.send(line);
}

// https://ircv3.net/specs/extensions/chathistory: channel history from the Channel object, in a chathistory batch.
// shortcut: DMs have no history yet, so a nick target gets an empty batch; store DMs per nick pair to add it.
export const commands: readonly Command[] = [
  {
    name: "CHATHISTORY",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const [raw = "", target = "", ...rest] = msg.params;
      const sub = raw.toUpperCase();

      // The client's subcommand: an unknown one is a FAIL.
      await match(sub)
        .with(HistorySubcommand.Targets, () => targets(ctx, msg.params.slice(1)))
        .with(P.union(HistorySubcommand.Latest, HistorySubcommand.Before, HistorySubcommand.After, HistorySubcommand.Around, HistorySubcommand.Between), async (asked) => {
          const query = parseQuery(asked, rest);

          if (target === "" || query === null) {
            ctx.standard(StandardReply.Fail, "CHATHISTORY", "INVALID_PARAMS", sub, "Invalid parameters");

            return;
          }

          let lines: Message[] = [];

          if (isChannel(target)) {
            const reply = await ctx.request(RequestKind.Op, { channel: target, op: { kind: OpKind.History, query } });

            if (!reply.ok) {
              ctx.standard(StandardReply.Fail, "CHATHISTORY", "INVALID_TARGET", sub, target, "Messages could not be retrieved");

              return;
            }

            lines = reply.replay.flatMap((item) => renderEvent(ctx.view, item.event, true) ?? []);
          }

          // The batch names the target canonically: the channel's display name, which joining recorded.
          const [start, ...more] = batched(ctx.view, "chathistory", [ctx.state.joined(target)?.name ?? target], lines);

          // draft/chathistory-end: fewer than asked for means there is nothing further to page to.
          if (start !== undefined) ctx.send(start.command === "BATCH" && lines.length < query.limit ? withTag(start, "draft/chathistory-end", "") : start);

          for (const line of more) ctx.send(line);
        })
        .otherwise(() => ctx.standard(StandardReply.Fail, "CHATHISTORY", "INVALID_PARAMS", raw, "Unknown command"));
    },
  },
];
