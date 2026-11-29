import { ERR, fold, format, isValidNick, message, RPL, type Message } from "@nosplit/protocol";

import type { Context } from "../../session/core/context.ts";
import { isChannel, sourceOf } from "../../session/output/renderers.ts";
import { Cap } from "../../session/registration/caps.ts";
import { MAXTARGETS, NICKLEN, STATUSMSG } from "../../shared/irc/limits.ts";
import { byteLength, MAX_BODY_BYTES } from "../../transport/lines.ts";
import { ChatCommand, EventKind } from "../../wire/events.ts";
import { RequestKind } from "../../wire/frames.ts";
import { OpKind } from "../../wire/ops.ts";
import type { Command } from "../command.ts";
import { NICKSERV, nickserv } from "../registration/nickserv.ts";

type TextCommand = typeof ChatCommand.Privmsg | typeof ChatCommand.Notice;

// Prefix characters are punctuation that needs no escaping inside a character class.
const STATUS_PREFIX = new RegExp(`^[${STATUSMSG}]*`);

// NOTICE never gets error replies (RFC 2812 3.3.2), so errors go through here.
function fail(ctx: Context, command: TextCommand, code: string, ...params: readonly string[]): void {
  if (command === ChatCommand.Privmsg) ctx.numeric(code, ...params);
}

async function sendText(ctx: Context, msg: Message, command: TextCommand): Promise<void> {
  const { state } = ctx;
  const [targets = "", text = ""] = msg.params;
  const from = state.registeredUser;

  if (targets === "") {
    fail(ctx, command, ERR.NORECIPIENT, `No recipient given (${command})`);

    return;
  }

  if (text === "") {
    fail(ctx, command, ERR.NOTEXTTOSEND, "No text to send");

    return;
  }

  // Client-only tags travel with the message for recipients that negotiated message-tags.
  const tags = state.caps.has(Cap.MessageTags) ? msg.tags.entries().filter(([key]) => key.startsWith("+")).toArray() : [];

  const list = targets.split(",").filter((target) => target !== "");

  for (const target of list.slice(0, MAXTARGETS)) {
    // The relayed line carries the full source, so it can outgrow 512 bytes; refuse rather than truncate, like Ergo.
    if (byteLength(format(message(command, [target, text], sourceOf(from)))) + 2 > MAX_BODY_BYTES) {
      fail(ctx, command, ERR.INPUTTOOLONG, "Line too long to be relayed without truncation");
      continue;
    }

    // STATUSMSG: "@#chan" reaches the channel's ops only; the channel decides who that is.
    const status = STATUS_PREFIX.exec(target)?.[0] ?? "";
    const channel = target.slice(status.length);

    if (isChannel(channel)) {
      const op = { kind: OpKind.Message, from, command, text, tags, status: status === "" ? undefined : status } as const;
      const reply = await ctx.request(RequestKind.Op, { channel, op });

      if (!reply.ok) fail(ctx, command, reply.numeric, ...reply.params);

      continue;
    }

    // accounts: the built-in NickServ answers here; nothing sent to it leaves this session.
    if (command === ChatCommand.Privmsg && fold(target) === fold(NICKSERV)) {
      await nickserv(ctx, text);
      continue;
    }

    // $masks and anything else that can't be a nick: no lookup, no Nick object created for it.
    if (!isValidNick(target, NICKLEN)) {
      fail(ctx, command, ERR.NOSUCHNICK, target, "No such nick/channel");
      continue;
    }

    const event = { kind: EventKind.Message, id: crypto.randomUUID(), at: Date.now(), sid: state.sid, from, command, target, text, tags } as const;
    const delivered = await ctx.request(RequestKind.Dm, { to: target, event });

    if (!delivered.ok) {
      fail(ctx, command, ERR.NOSUCHNICK, target, "No such nick/channel");
      continue;
    }

    // queries: RPL_AWAY when the recipient is away (https://modern.ircdocs.horse/#away-message).
    if (command === ChatCommand.Privmsg && delivered.away !== undefined) ctx.numeric(RPL.AWAY, target, delivered.away);

    ctx.deliver(event);
  }

  const extra = list[MAXTARGETS];

  if (extra !== undefined) fail(ctx, command, ERR.TOOMANYTARGETS, extra, `Too many targets, only the first ${MAXTARGETS} were sent`);
}

export const commands: readonly Command[] = [
  { name: ChatCommand.Privmsg, min: 0, registered: true, handle: (ctx, msg) => sendText(ctx, msg, ChatCommand.Privmsg) },
  { name: ChatCommand.Notice, min: 0, registered: true, handle: (ctx, msg) => sendText(ctx, msg, ChatCommand.Notice) },
];
