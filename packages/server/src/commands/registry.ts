import type { Command } from "./command.ts";
import { commands as account } from "./account.ts";
import { commands as away } from "./away.ts";
import { commands as cap } from "./cap.ts";
import { commands as channel } from "./channel.ts";
import { commands as connection } from "./connection.ts";
import { commands as history } from "./history.ts";
import { commands as ircv3 } from "./ircv3.ts";
import { commands as message } from "./message.ts";
import { commands as mode } from "./mode.ts";
import { commands as moderation } from "./moderation.ts";
import { commands as monitor } from "./monitor.ts";
import { commands as oper } from "./oper.ts";
import { commands as query } from "./query.ts";
import { commands as server } from "./server.ts";
import { commands as who } from "./who.ts";
import { commands as whois } from "./whois.ts";

// One file per command group. Adding a command is adding an entry to its group's array.
const GROUPS = [account, away, cap, channel, connection, history, ircv3, message, mode, moderation, monitor, oper, query, server, who, whois];

export const COMMANDS: ReadonlyMap<string, Command> = new Map(GROUPS.flat().map((command) => [command.name, command]));
