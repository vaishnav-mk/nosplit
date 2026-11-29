import { commands as channel } from "./channels/channel.ts";
import { commands as mode } from "./channels/mode.ts";
import { commands as moderation } from "./channels/moderation.ts";
import type { Command } from "./command.ts";
import { commands as history } from "./messaging/history.ts";
import { commands as ircv3 } from "./messaging/ircv3.ts";
import { commands as message } from "./messaging/message.ts";
import { commands as query } from "./queries/query.ts";
import { commands as server } from "./queries/server.ts";
import { commands as who } from "./queries/who.ts";
import { commands as whois } from "./queries/whois.ts";
import { commands as account } from "./registration/account.ts";
import { commands as cap } from "./registration/cap.ts";
import { commands as connection } from "./registration/connection.ts";
import { commands as away } from "./users/away.ts";
import { commands as monitor } from "./users/monitor.ts";
import { commands as oper } from "./users/oper.ts";

// One file per command group. Adding a command is adding an entry to its group's array.
const GROUPS = [account, away, cap, channel, connection, history, ircv3, message, mode, moderation, monitor, oper, query, server, who, whois];

export const COMMANDS: ReadonlyMap<string, Command> = new Map(GROUPS.flat().map((command) => [command.name, command]));
