import { prefixes } from "../../session/output/render.ts";
import type { ClientView } from "../../session/output/renderers.ts";
import { UserMode } from "../../shared/irc/limits.ts";
import type { User } from "../../wire/events.ts";

export interface WhoRow {
  // The channel shown in the reply, or "*".
  readonly channel: string;
  readonly user: User;
  // Membership prefix modes in that channel.
  readonly modes: string;
}

export interface WhoOptions {
  // The "o" flag: operators only.
  readonly opers: boolean;
  // WHOX field letters and query token, or null for a plain 352 reply.
  readonly fields: string | null;
  readonly token: string;
}

// The second WHO parameter: flags, then optionally %fields[,token] (https://ircv3.net/specs/extensions/whox).
export function parseWhoOptions(param: string): WhoOptions {
  const percent = param.indexOf("%");
  const flags = percent === -1 ? param : param.slice(0, percent);
  const [fields = "", token = ""] = percent === -1 ? [] : param.slice(percent + 1).split(",");

  return { opers: flags.includes("o"), fields: percent === -1 ? null : fields, token };
}

// H (here) or G (gone), * for operators, then channel prefixes.
export function whoFlags(view: ClientView, row: WhoRow): string {
  const oper = row.user.modes?.includes(UserMode.Oper) === true ? "*" : "";

  return `${row.user.away === undefined ? "H" : "G"}${oper}${prefixes(view, row.modes)}`;
}

// The 354 params after the client nick (tcuihsnfdlaor).
export function whoxParams(view: ClientView, row: WhoRow, options: WhoOptions): string[] {
  const { user } = row;
  const fields = options.fields ?? "";

  // In the order replies list them, whatever order they were asked in.
  const values = new Map([
    ["t", options.token === "" ? "0" : options.token],
    ["c", row.channel],
    ["u", user.user],
    // Real IPs are never shown.
    ["i", "255.255.255.255"],
    ["h", user.host],
    ["s", view.server],
    ["n", user.nick],
    ["f", whoFlags(view, row)],
    ["d", "0"],
    // shortcut: idle needs a round trip to the user's relay per row; WHOIS has the real number.
    ["l", "0"],
    ["a", user.account ?? "0"],
    ["o", "n/a"],
    ["r", user.realname],
  ]);

  return [...values].flatMap(([letter, value]) => (fields.includes(letter) ? [value] : []));
}
