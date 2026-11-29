import type { Message } from "@nosplit/protocol";
import { match } from "ts-pattern";
import { applyIsupport, splitPrefixed } from "../state/isupport.ts";
import { memberTotals, sortMembers } from "../state/members.ts";
import { addActive, addLine, addTo, findWindow, idOf, updateWindow } from "../state/state.ts";
import { LineKind, WindowKind, type ClientState, type IrcWindow } from "../state/types.ts";
import { setChannelModes } from "./modes.ts";

const WHOIS = new Map([
  ["313", "operator"],
  ["319", "channels"],
  ["330", "account "],
  ["338", "actually"],
  ["378", "hostname"],
  ["379", "modes   "],
  ["671", "secure  "],
]);

const date = (seconds: string) => new Date(Number(seconds) * 1000).toLocaleString("en-GB");

function duration(seconds: number): string {
  const d = Math.floor(seconds / 86400),
    h = Math.floor(seconds / 3600) % 24,
    m = Math.floor(seconds / 60) % 60;

  return `${d} days ${h} hours ${m} mins ${seconds % 60} secs`;
}

function joinedWindow(state: ClientState, channel: string): IrcWindow | undefined {
  const w = findWindow(state, idOf(state, channel));

  return w?.joined ? w : undefined;
}

function names(state: ClientState, channel: string, entries: readonly string[], time: number): ClientState {
  const w = joinedWindow(state, channel);

  if (!w) return addActive(state, { kind: LineKind.Names, channel, names: [...entries], total: "" }, time);

  return updateWindow(state, w.id, (win) => {
    const members = win.syncing ? new Map(win.members) : new Map();

    for (const entry of entries) {
      const { prefixes, nick, userhost } = splitPrefixed(state.server, entry);
      const known = win.members.get(idOf(state, nick));
      members.set(idOf(state, nick), { nick, prefixes, away: known?.away ?? false, userhost: userhost || (known?.userhost ?? "") });
    }

    return { ...win, members, syncing: true };
  });
}

function endOfNames(state: ClientState, channel: string, time: number): ClientState {
  const w = joinedWindow(state, channel);

  if (!w) return state;

  const sorted = sortMembers(state.server, w.members.values());
  const list = sorted.map((m) => `${m.prefixes.charAt(0)}${m.nick}`);
  const total = memberTotals(state.server, sorted);

  return addLine(updateWindow(state, w.id, (win) => ({ ...win, syncing: false })), w.id, { kind: LineKind.Names, channel, names: list, total }, time);
}

/** Lines for a channel go to its window when we have one, else to the active window. */
function toChannel(state: ClientState, channel: string, text: string, time: number): ClientState {
  const w = findWindow(state, idOf(state, channel));

  return w ? addLine(state, w.id, { kind: LineKind.Info, text }, time) : addActive(state, { kind: LineKind.Info, text }, time);
}

export function handleNumeric(state: ClientState, msg: Message, time: number): ClientState {
  const [, a = "", b = "", c = ""] = msg.params;
  const rest = msg.params.slice(1);
  const last = rest.at(-1) ?? "";
  const info = (text: string) => addTo(state, "", { kind: LineKind.Info, text }, time);
  const active = (text: string) => addActive(state, { kind: LineKind.Info, text }, time);

  return match(msg.command)
    .with("001", () => addTo({ ...state, nick: msg.params[0] ?? state.nick, server: { ...state.server, name: msg.source ?? "" } }, "", { kind: LineKind.Info, text: last }, time))
    .with("005", () => {
      const tokens = rest.slice(0, -1);

      return addTo({ ...state, server: applyIsupport(state.server, tokens) }, "", { kind: LineKind.Info, text: `${tokens.join(" ")} are supported by this server` }, time);
    })
    .with("221", () => ({ ...state, userModes: a.replace(/[+-]/g, "") }))
    .with("301", () => active(`${a} is away: ${b}`))
    .with("305", "306", (command) => addActive({ ...state, away: command === "306" }, { kind: LineKind.Info, text: last }, time))
    .with("311", () => addActive(active(`${a} [${b}@${c}]`), { kind: LineKind.Info, text: ` ircname  : ${last}` }, time))
    .with("317", () => active(` idle     : ${duration(Number(b))}${rest[3] ? ` [signon: ${date(c)}]` : ""}`))
    .with("318", () => active("End of WHOIS"))
    .with("321", "908", () => state)
    .with("322", () => info(`${a.padEnd(20)} ${b.padStart(4)} ${c}`))
    .with("324", () => (joinedWindow(state, a) ? setChannelModes(state, a, rest.slice(1)) : active(`mode/${a} [${rest.slice(1).join(" ")}]`)))
    .with("329", () => toChannel(state, a, `Channel ${a} created ${date(b)}`, time))
    .with("331", () => toChannel(state, a, `No topic set for ${a}`, time))
    .with("332", () => toChannel(updateWindow(state, idOf(state, a), (w) => ({ ...w, topic: b })), a, `Topic for ${a}: ${b}`, time))
    .with("333", () => {
      const [nick = b, host] = b.split("!");

      return toChannel(state, a, `Topic set by ${nick}${host ? ` [${host}]` : ""} [${date(c)}]`, time);
    })
    .with("353", () => names(state, b, c.split(" ").filter((n) => n !== ""), time))
    .with("366", () => endOfNames(state, a, time))
    .with("265", "266", "900", "903", () => info(last))
    .with("433", () => active(`Nick ${a} is already in use`))
    .with("376", "422", () => (state.windows.some((w) => w.kind !== WindowKind.Status) ? info(last) : addTo(info(last), "", { kind: LineKind.Info, text: "Type /join #channel to join a channel, or /help." }, time)))
    .with("312", () => active(` server   : ${b} [${c}]`))
    .with("902", "904", "905", "906", () => addTo(state, "", { kind: LineKind.Error, text: last }, time))
    .otherwise((command) => {
      const whois = WHOIS.get(command);

      if (whois) return active(` ${whois} : ${rest.slice(1).join(" ")}`);

      const code = Number(command);

      if (code >= 400 && code < 600) {
        const middle = rest.slice(0, -1).join(" ");

        return addActive(state, { kind: LineKind.Error, text: middle ? `${middle}: ${last}` : last }, time);
      }

      return info(rest.join(" "));
    });
}
