import { ERR, message, type Message } from "@nosplit/protocol";

import type { Command } from "../commands/command.ts";
import { COMMANDS } from "../commands/registry.ts";
import { byteLength, isTooLong } from "../transport/lines.ts";
import type { Context } from "./context.ts";

// https://ircv3.net/specs/extensions/message-tags: client tag data is capped at 4094 bytes plus "@" and " ".
const CLIENT_TAGS_BYTES = 4096;

export function tooLong(line: string): boolean {
  return isTooLong(line) || (line.startsWith("@") && byteLength(line.slice(0, line.indexOf(" ") + 1)) > CLIENT_TAGS_BYTES);
}

// The command to run for a parsed line, or null after replying with why it can't run.
export function admit(ctx: Context, line: string, parsed: Message): Command | null {
  const { state } = ctx;

  // shortcut: transports decode with replacement, so U+FFFD stands in for invalid UTF-8 (a literal U+FFFD is refused too); a fatal decode in transport/ would tell them apart.
  if (line.includes("\uFFFD")) {
    ctx.send(message("FAIL", [parsed.command, "INVALID_UTF8", "Message rejected for containing invalid UTF-8"], ctx.server.name));

    return null;
  }

  const command = COMMANDS.get(parsed.command);

  if (command === undefined) {
    if (state.registered) ctx.numeric(ERR.UNKNOWNCOMMAND, parsed.command, "Unknown command");
    else ctx.numeric(ERR.NOTREGISTERED, "You have not registered");

    return null;
  }

  if (command.registered && !state.registered) {
    ctx.numeric(ERR.NOTREGISTERED, "You have not registered");

    return null;
  }

  if (parsed.params.length < command.min) {
    ctx.numeric(ERR.NEEDMOREPARAMS, parsed.command, "Not enough parameters");

    return null;
  }

  return command;
}
