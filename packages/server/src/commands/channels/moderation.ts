import { ERR, fold, isChannelName, RPL } from "@nosplit/protocol";

import type { Context } from "../../session/core/context.ts";
import type { SessionState } from "../../session/core/state.ts";
import { CHANNELLEN, CHANTYPES, KICKLEN } from "../../shared/irc/limits.ts";
import { EventKind, type NetworkEvent } from "../../wire/events.ts";
import { RequestKind } from "../../wire/frames.ts";
import { OpKind } from "../../wire/ops.ts";
import type { Command } from "../command.ts";

// Advertised as TARGMAX=KICK:4; extra targets are dropped silently, as modern.ircdocs.horse allows.
const KICK_TARGETS = 4;

// Our own KICK and INVITE as they arrive: a kick ends membership, an invite joins the INVITE list until we join.
export function trackModeration(state: SessionState, event: NetworkEvent): void {
  if (event.kind === EventKind.Kick && event.target === state.sid) state.leave(event.channel);

  if (event.kind === EventKind.Invite && event.target === state.sid) state.invited.set(fold(event.channel), event.channel);

  if (event.kind === EventKind.Join && event.sid === state.sid) state.invited.delete(fold(event.channel));
}

async function kick(ctx: Context, channel: string, nick: string, reason: string): Promise<void> {
  if (!isChannelName(channel, CHANTYPES, CHANNELLEN)) {
    ctx.numeric(ERR.NOSUCHCHANNEL, channel, "No such channel");

    return;
  }

  const reply = await ctx.request(RequestKind.Op, { channel, op: { kind: OpKind.Kick, nick, reason } });

  if (!reply.ok) ctx.numeric(reply.numeric, ...reply.params);
}

async function invite(ctx: Context, nick: string, channel: string): Promise<void> {
  const { state } = ctx;
  const from = state.user;
  const owner = await ctx.request(RequestKind.Whois, { name: nick });

  if (from === null) return;

  if (owner === null) {
    ctx.numeric(ERR.NOSUCHNICK, nick, "No such nick/channel");

    return;
  }

  if (!isChannelName(channel, CHANTYPES, CHANNELLEN)) {
    ctx.numeric(ERR.NOSUCHCHANNEL, channel, "No such channel");

    return;
  }

  const target = owner.user.nick;
  const reply = await ctx.request(RequestKind.Op, { channel, op: { kind: OpKind.Invite, nick: target, target: owner.sid } });

  if (!reply.ok) {
    ctx.numeric(reply.numeric, ...reply.params);

    return;
  }

  const name = state.joined(channel)?.name ?? channel;
  const event = { kind: EventKind.Invite, id: crypto.randomUUID(), at: Date.now(), sid: state.sid, from, channel: name, nick: target, target: owner.sid, to: [] } as const;

  ctx.numeric(RPL.INVITING, target, name);
  await ctx.request(RequestKind.Invite, { relay: owner.relay, event });
}

export const commands: readonly Command[] = [
  {
    name: "KICK",
    min: 2,
    registered: true,
    async handle(ctx, msg) {
      const [channels = "", nicks = "", comment = ""] = msg.params;
      const names = channels.split(",");
      const reason = (comment || ctx.state.target).slice(0, KICKLEN);
      // One channel takes every nick; several pair up with the nicks in order.
      const pairs = nicks.split(",").map((nick, index) => [names.length === 1 ? (names[0] ?? "") : (names[index] ?? ""), nick] as const);

      for (const [channel, nick] of pairs.slice(0, KICK_TARGETS)) {
        if (channel !== "" && nick !== "") await kick(ctx, channel, nick, reason);
      }
    },
  },
  {
    name: "INVITE",
    min: 0,
    registered: true,
    async handle(ctx, msg) {
      const [nick, channel] = msg.params;

      if (nick === undefined) {
        for (const name of ctx.state.invited.values()) ctx.numeric(RPL.INVITELIST, name);

        ctx.numeric(RPL.ENDOFINVITELIST, "End of /INVITE list");

        return;
      }

      if (channel === undefined) {
        ctx.numeric(ERR.NEEDMOREPARAMS, "INVITE", "Not enough parameters");

        return;
      }

      await invite(ctx, nick, channel);
    },
  },
];
