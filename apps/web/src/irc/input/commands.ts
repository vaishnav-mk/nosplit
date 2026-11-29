import { format, message } from "@nosplit/protocol";
import { WindowKind, type IrcWindow } from "../state/types.ts";

export const EffectKind = {
  Send: "send",
  Say: "say",
  Open: "open",
  Close: "close",
  Clear: "clear",
  Window: "window",
  Quit: "quit",
  Error: "error",
  Info: "info",
} as const;

export type EffectKind = (typeof EffectKind)[keyof typeof EffectKind];

export type Effect =
  | { readonly kind: typeof EffectKind.Send; readonly line: string }
  | { readonly kind: typeof EffectKind.Say; readonly target: string; readonly text: string; readonly action: boolean }
  | { readonly kind: typeof EffectKind.Open; readonly name: string }
  | { readonly kind: typeof EffectKind.Close | typeof EffectKind.Clear }
  | { readonly kind: typeof EffectKind.Window; readonly target: string }
  | { readonly kind: typeof EffectKind.Quit; readonly reason: string }
  | { readonly kind: typeof EffectKind.Error | typeof EffectKind.Info; readonly text: string };

export interface CommandContext {
  readonly window: IrcWindow;
  readonly chantypes: string;
}

export const HELP =
  "Commands: /join /part /msg /query /me /nick /topic /whois /names /list /mode /kick /away /quit /raw /close /clear /skin /nicklist /window";

const send = (command: string, ...params: string[]): Effect => ({ kind: EffectKind.Send, line: format(message(command, params)) });
const error = (text: string): Effect => ({ kind: EffectKind.Error, text });

/** Splits off the first `count` words; the remainder keeps its spaces. */
function words(args: string, count: number): string[] {
  const out: string[] = [];
  let rest = args.trimStart();

  for (let i = 0; i < count && rest !== ""; i++) {
    const space = rest.indexOf(" ");
    out.push(space < 0 ? rest : rest.slice(0, space));
    rest = space < 0 ? "" : rest.slice(space + 1).trimStart();
  }

  return rest === "" ? out : [...out, rest];
}

/** Turns one line of input into effects. Plain text goes to the window's channel or query. */
export function runInput(input: string, ctx: CommandContext): readonly Effect[] {
  const { window: w, chantypes } = ctx;
  const here = w.kind === WindowKind.Status ? null : w.name;
  const isChan = (name: string) => name !== "" && chantypes.includes(name.charAt(0));
  const channelHere = w.kind === WindowKind.Channel ? w.name : null;

  if (!input.startsWith("/") || input.startsWith("//")) {
    const text = input.startsWith("//") ? input.slice(1) : input;

    if (text === "") return [];

    return here ? [{ kind: EffectKind.Say, target: here, text, action: false }] : [error("Not joined to any channel or query. Try /join #nosplit")];
  }

  const space = input.indexOf(" ");
  const name = (space < 0 ? input.slice(1) : input.slice(1, space)).toLowerCase();
  const args = space < 0 ? "" : input.slice(space + 1);

  switch (name) {
    case "join":
    case "j": {
      const [channels = "", key] = words(args, 1);

      if (channels === "") return [error("Usage: /join #channel [key]")];
      const list = channels.split(",").map((c) => (isChan(c) ? c : `#${c}`)).join(",");

      return [key ? send("JOIN", list, key) : send("JOIN", list)];
    }

    case "part":
    case "leave": {
      const [first = "", ...rest] = words(args, 1);
      const named = isChan(first);
      const channel = named ? first : channelHere;
      const reason = (named ? rest : [first, ...rest]).join(" ").trim();

      if (!channel) return [error("Usage: /part #channel [reason]")];

      return [reason ? send("PART", channel, reason) : send("PART", channel)];
    }

    case "msg":
    case "query": {
      const [target = "", text = ""] = words(args, 1);

      if (target === "") return [error(`Usage: /${name} <nick> [message]`)];
      const opens: Effect[] = name === "query" ? [{ kind: EffectKind.Open, name: target }] : [];

      return text ? [...opens, { kind: EffectKind.Say, target, text, action: false }] : opens;
    }

    case "me":
      return here ? [{ kind: EffectKind.Say, target: here, text: args, action: true }] : [error("/me needs a channel or query")];
    case "notice": {
      const [target = "", text = ""] = words(args, 1);

      return target && text ? [send("NOTICE", target, text)] : [error("Usage: /notice <target> <message>")];
    }

    case "nick":
      return args.trim() ? [send("NICK", args.trim())] : [error("Usage: /nick <newnick>")];
    case "topic": {
      const [first = "", rest = ""] = words(args, 1);
      const named = isChan(first);
      const channel = named ? first : channelHere;
      const text = named ? rest : args;

      if (!channel) return [error("Usage: /topic #channel [topic]")];

      return [text ? send("TOPIC", channel, text) : send("TOPIC", channel)];
    }

    case "whois":
    case "wi": {
      const nick = args.trim() || (w.kind === WindowKind.Query ? w.name : "");

      return nick ? [send("WHOIS", nick)] : [error("Usage: /whois <nick>")];
    }

    case "names": {
      const channel = args.trim() || channelHere;

      return channel ? [send("NAMES", channel)] : [error("Usage: /names #channel")];
    }

    case "list":
      return [args.trim() ? send("LIST", ...args.trim().split(/\s+/)) : send("LIST")];
    case "mode": {
      const parts = args.trim().split(/\s+/).filter((p) => p !== "");
      const first = parts[0] ?? "";
      const target = first === "" || /^[+-]/.test(first) ? channelHere : null;

      if (target) return [send("MODE", target, ...parts)];

      return first ? [send("MODE", ...parts)] : [error("Usage: /mode [target] <modes>")];
    }

    case "kick":
    case "k": {
      const [first = "", ...rest] = words(args, 1);
      const named = isChan(first);
      const [nick = "", reason = ""] = named ? words(rest.join(" "), 1) : [first, rest.join(" ")];
      const channel = named ? first : channelHere;

      if (!channel || nick === "") return [error("Usage: /kick [#channel] <nick> [reason]")];

      return [reason ? send("KICK", channel, nick, reason) : send("KICK", channel, nick)];
    }

    case "away":
      return [args.trim() ? send("AWAY", args) : send("AWAY")];
    case "quit":
    case "exit":
      return [{ kind: EffectKind.Quit, reason: args || "Leaving" }];
    case "raw":
    case "quote":
      return args.trim() ? [{ kind: EffectKind.Send, line: args.trim() }] : [error("Usage: /raw <line>")];
    case "close":
    case "wc": {
      const parts: Effect[] = channelHere && w.joined ? [send("PART", channelHere)] : [];

      return [...parts, { kind: EffectKind.Close }];
    }

    case "clear":
      return [{ kind: EffectKind.Clear }];
    case "window":
    case "win":
      return [{ kind: EffectKind.Window, target: args.trim().replace(/^goto\s+/, "") }];
    case "help":
      return [{ kind: EffectKind.Info, text: HELP }];
  }

  return [error(`Unknown command: ${name}`)];
}
