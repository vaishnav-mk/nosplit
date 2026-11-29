import { ERR, fold, formatModes, isChannelName, message, parseModes, RPL, type ModeChange } from "@nosplit/protocol";

import type { Context } from "../../session/core/context.ts";
import { isChannel } from "../../session/output/renderers.ts";
import { refreshUser } from "../../session/registration/login.ts";
import { CHANNEL_MODES, CHANNELLEN, CHANTYPES, USER_MODES, UserMode } from "../../shared/irc/limits.ts";
import { RequestKind } from "../../wire/frames.ts";
import { OpKind } from "../../wire/ops.ts";
import type { Command } from "../command.ts";

// User modes a client may set on itself; o comes from OPER and can only be dropped.
const SELF_SET = USER_MODES.replace(UserMode.Oper, "");

async function channelMode(ctx: Context, channel: string, modes: string | undefined, args: readonly string[]): Promise<void> {
  if (!isChannelName(channel, CHANTYPES, CHANNELLEN)) {
    ctx.numeric(ERR.NOSUCHCHANNEL, channel, "No such channel");

    return;
  }

  const parsed = parseModes(modes ?? "", args, CHANNEL_MODES);

  for (const mode of parsed.unknown) ctx.numeric(ERR.UNKNOWNMODE, mode, "is unknown mode char to me");

  if (modes !== undefined && parsed.changes.length === 0) return;

  const reply = await ctx.request(RequestKind.Op, { channel, op: { kind: OpKind.Mode, changes: parsed.changes } });

  if (!reply.ok) {
    ctx.numeric(reply.numeric, ...reply.params);

    return;
  }

  for (const { numeric, params } of reply.numerics ?? []) {
    const [nick = ""] = params;

    // The channel only knows its members; a nick that isn't on the network at all is 401, not 441.
    if (numeric === ERR.USERNOTINCHANNEL && (await ctx.request(RequestKind.Whois, { name: nick })) === null) ctx.numeric(ERR.NOSUCHNICK, nick, "No such nick/channel");
    else ctx.numeric(numeric, ...params);
  }
}

async function userMode(ctx: Context, target: string, modes: string | undefined): Promise<void> {
  const { state } = ctx;

  if (fold(target) !== fold(state.registeredUser.nick)) {
    if ((await ctx.request(RequestKind.Whois, { name: target })) === null) ctx.numeric(ERR.NOSUCHNICK, target, "No such nick/channel");
    else ctx.numeric(ERR.USERSDONTMATCH, "Can't change mode for other users");

    return;
  }

  if (modes === undefined) {
    ctx.numeric(RPL.UMODEIS, `+${state.modes}`);

    return;
  }

  const held = new Set(state.modes);
  const applied: ModeChange[] = [];
  let add = true;
  let unknown = false;

  for (const mode of modes) {
    if (mode === "+" || mode === "-") add = mode === "+";
    else if (!USER_MODES.includes(mode)) unknown = true;
    else if (held.has(mode) !== add && (SELF_SET.includes(mode) || !add)) {
      if (add) held.add(mode);
      else held.delete(mode);

      applied.push({ add, mode, arg: null });
    }
  }

  if (unknown) ctx.numeric(ERR.UMODEUNKNOWNFLAG, "Unknown MODE flag");

  if (applied.length === 0) return;

  state.modes = [...held].sort().join("");
  ctx.send(message("MODE", [state.target, ...formatModes(applied)], state.source));
  // WHO masks and LUSERS read +i and +o from the nick owner and Directory; channels keep the member's copy.
  await refreshUser(ctx);
}

export const commands: readonly Command[] = [
  {
    name: "MODE",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const [target = "", modes, ...args] = msg.params;

      if (isChannel(target)) await channelMode(ctx, target, modes, args);
      else await userMode(ctx, target, modes);
    },
  },
];
