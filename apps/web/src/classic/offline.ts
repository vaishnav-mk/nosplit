import { isValidNick } from "@nosplit/protocol";
import { match } from "ts-pattern";
import { HELP } from "../irc/input/commands.ts";

export const Offline = { Say: "say", Nick: "nick", Connect: "connect", Skin: "skin" } as const;

export type Offline = (typeof Offline)[keyof typeof Offline];

export type OfflineResult =
  | { readonly kind: typeof Offline.Say; readonly text: string; readonly error: boolean }
  | { readonly kind: typeof Offline.Nick; readonly nick: string }
  | { readonly kind: typeof Offline.Connect; readonly url: string }
  | { readonly kind: typeof Offline.Skin };

// Everything /help lists needs a connection; irssi answers those with "Not connected to server".
const ONLINE = new Set(HELP.split(" ").slice(1).map((name) => name.slice(1)));

const say = (text: string, error = false): OfflineResult => ({ kind: Offline.Say, text, error });

/** What a line typed into the status window does before we're connected, the way irssi answers it. */
export function offlineCommand(line: string, defaultUrl: string): OfflineResult {
  if (!line.startsWith("/")) return say("Not connected to server", true);

  const [command = "", ...args] = line.slice(1).trim().split(/\s+/);

  return match(command.toLowerCase())
    .with("connect", "server", () => {
      const [address] = args;

      if (address === undefined) return { kind: Offline.Connect, url: defaultUrl } as const;

      return /^wss?:\/\/\S+$/.test(address) ? ({ kind: Offline.Connect, url: address } as const) : say(`${address}: browsers can only connect to ws:// or wss:// servers`, true);
    })
    .with("nick", () => {
      const [nick] = args;

      if (nick === undefined) return say("Not enough parameters given", true);

      return isValidNick(nick, 30) ? ({ kind: Offline.Nick, nick } as const) : say(`${nick} Erroneous Nickname`, true);
    })
    .with("skin", () => ({ kind: Offline.Skin }) as const)
    .with("help", () => say(HELP.replace("Commands:", "Commands: /connect /server")))
    .otherwise((name) => say(ONLINE.has(name) ? "Not connected to server" : `Unknown command: ${command}`, true));
}
