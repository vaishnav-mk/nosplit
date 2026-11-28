import { ERR, type Message } from "@nosplit/protocol";

import type { Context } from "../session/context.ts";
import { isChannel } from "../session/renderers.ts";
import type { Command } from "./command.ts";

type TextCommand = "PRIVMSG" | "NOTICE";

// NOTICE never gets error replies (RFC 2812 3.3.2), so errors go through here.
function fail(ctx: Context, command: TextCommand, code: string, ...params: readonly string[]): void {
  if (command === "PRIVMSG") ctx.numeric(code, ...params);
}

async function sendText(ctx: Context, msg: Message, command: TextCommand): Promise<void> {
  const { state } = ctx;
  const [targets = "", text = ""] = msg.params;
  const from = state.user;

  if (from === null) return;

  if (targets === "") {
    fail(ctx, command, ERR.NORECIPIENT, `No recipient given (${command})`);

    return;
  }

  if (text === "") {
    fail(ctx, command, ERR.NOTEXTTOSEND, "No text to send");

    return;
  }

  // Client-only tags travel with the message for recipients that negotiated message-tags.
  const tags = state.caps.has("message-tags") ? msg.tags.entries().filter(([key]) => key.startsWith("+")).toArray() : [];

  for (const target of targets.split(",")) {
    if (target === "") continue;

    if (isChannel(target)) {
      const reply = await ctx.request("op", { channel: target, op: { kind: "message", from, command, text, tags } });

      if (!reply.ok) fail(ctx, command, reply.numeric, ...reply.params);

      continue;
    }

    const event = { kind: "message", id: crypto.randomUUID(), at: Date.now(), sid: state.sid, from, command, target, text, tags } as const;
    const delivered = await ctx.request("dm", { to: target, event });

    if (!delivered.ok) {
      fail(ctx, command, ERR.NOSUCHNICK, target, "No such nick/channel");
      continue;
    }

    ctx.deliver(event);
  }
}

export const commands: readonly Command[] = [
  { name: "PRIVMSG", min: 0, registered: true, handle: (ctx, msg) => sendText(ctx, msg, "PRIVMSG") },
  { name: "NOTICE", min: 0, registered: true, handle: (ctx, msg) => sendText(ctx, msg, "NOTICE") },
];
