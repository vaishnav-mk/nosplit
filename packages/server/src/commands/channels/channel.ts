import { ERR, isChannelName, RPL } from "@nosplit/protocol";

import type { Context } from "../../session/core/context.ts";
import { hidden, implicitNames, namesReplies } from "../../session/output/render.ts";
import { Cap } from "../../session/registration/caps.ts";
import { CHANNELLEN, CHANTYPES, TOPICLEN } from "../../shared/irc/limits.ts";
import type { ChannelView } from "../../wire/events.ts";
import { RequestKind } from "../../wire/frames.ts";
import { OpKind } from "../../wire/ops.ts";
import type { Command } from "../command.ts";

function showTopic(ctx: Context, view: ChannelView): void {
  if (view.topic === null) {
    ctx.numeric(RPL.NOTOPIC, view.name, "No topic is set");

    return;
  }

  ctx.numeric(RPL.TOPIC, view.name, view.topic.text);
  ctx.numeric(RPL.TOPICWHOTIME, view.name, view.topic.by, String(Math.floor(view.topic.at / 1000)));
}

// A channel that exists: someone is in it.
async function existing(ctx: Context, name: string): Promise<ChannelView | null> {
  const view = await ctx.request(RequestKind.Channel, { name });

  return view !== null && view.members.length > 0 ? view : null;
}

async function part(ctx: Context, name: string, reason: string | null): Promise<void> {
  const reply = await ctx.request(RequestKind.Op, { channel: name, op: { kind: OpKind.Part, reason } });

  if (!reply.ok) ctx.numeric(reply.numeric, ...reply.params);
  else ctx.state.leave(name);
}

export const commands: readonly Command[] = [
  {
    name: "JOIN",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const { state } = ctx;
      const user = state.user;

      if (user === null) return;

      if (msg.params[0] === "0") {
        for (const joined of state.channels.values()) await part(ctx, joined.name, null);

        return;
      }

      const keys = (msg.params[1] ?? "").split(",");

      for (const [index, name] of (msg.params[0] ?? "").split(",").entries()) {
        if (name === "") continue;

        if (!isChannelName(name, CHANTYPES, CHANNELLEN)) {
          ctx.numeric(ERR.NOSUCHCHANNEL, name, "No such channel");
          continue;
        }

        if (state.joined(name) !== undefined) continue;

        const key = keys[index] ?? "";
        const names = !ctx.view.caps.has(Cap.NoImplicitNames);
        const reply = await ctx.request(RequestKind.Op, { channel: name, op: { kind: OpKind.Join, name, user, key: key === "" ? null : key }, names });

        if (!reply.ok) {
          ctx.numeric(reply.numeric, ...reply.params);
          continue;
        }

        state.join(name, 0);

        const view = reply.view ?? (await ctx.request(RequestKind.Channel, { name }));

        if (view === null) continue;

        state.join(view.name, Math.max(view.seq, state.joined(name)?.seq ?? 0));

        if (view.topic !== null) showTopic(ctx, view);

        for (const line of implicitNames(ctx.view, view)) ctx.send(line);
      }
    },
  },
  {
    name: "PART",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const reason = msg.params[1] ?? null;

      for (const name of (msg.params[0] ?? "").split(",")) {
        if (name === "") continue;

        if (ctx.state.joined(name) !== undefined) {
          await part(ctx, name, reason);
          continue;
        }

        const view = await existing(ctx, name);

        if (view === null) ctx.numeric(ERR.NOSUCHCHANNEL, name, "No such channel");
        else ctx.numeric(ERR.NOTONCHANNEL, view.name, "You're not on that channel");
      }
    },
  },
  {
    name: "TOPIC",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const name = msg.params[0] ?? "";
      const topic = msg.params[1];

      if (topic !== undefined) {
        const reply = await ctx.request(RequestKind.Op, { channel: name, op: { kind: OpKind.Topic, topic: topic.slice(0, TOPICLEN) } });

        if (!reply.ok) ctx.numeric(reply.numeric, ...reply.params);

        return;
      }

      const view = await existing(ctx, name);

      // Viewing a topic needs membership: modern.ircdocs.horse allows 442 here, and Ergo sends it.
      if (view === null) ctx.numeric(ERR.NOSUCHCHANNEL, name, "No such channel");
      else if (ctx.state.joined(name) === undefined) ctx.numeric(ERR.NOTONCHANNEL, view.name, "You're not on that channel");
      else showTopic(ctx, view);
    },
  },
  {
    name: "NAMES",
    min: 0,
    registered: true,
    async handle(ctx, msg) {
      const names = (msg.params[0] ?? "").split(",").filter((name) => name !== "");

      // Listing every channel on the network is unbounded; Ergo also answers a bare NAMES with only 366.
      if (names.length === 0) {
        ctx.numeric(RPL.ENDOFNAMES, "*", "End of /NAMES list");

        return;
      }

      // 353s for each channel that exists, then one 366 naming the whole list (RFC 2812 3.2.5).
      for (const name of names) {
        const view = await existing(ctx, name);
        const shown = view !== null && (!hidden(view) || ctx.state.joined(name) !== undefined);

        for (const line of shown ? namesReplies(ctx.view, view).slice(0, -1) : []) ctx.send(line);
      }

      ctx.numeric(RPL.ENDOFNAMES, names.join(","), "End of /NAMES list");
    },
  },
];
