import { completeMask, ERR, type ModeChange } from "@nosplit/protocol";
import { match } from "ts-pattern";

import { CHANNEL_MODES, ChannelMode, KEYLEN, MAXLIST, MemberMode, PREFIX_MODES } from "../../../shared/irc/limits.ts";
import type { Member } from "../../../wire/events.ts";
import type { OpNumeric } from "../../../wire/modes.ts";
import { Setting, type ChannelStore, type StoredMember } from "../store/store.ts";
import { findMask, readList, writeList } from "./lists.ts";
import { listReplies } from "./query.ts";

export interface ModeInput {
  readonly store: ChannelStore;
  readonly channel: string;
  readonly sender: StoredMember | null;
  readonly changes: readonly ModeChange[];
  readonly now: number;
}

export interface ModeOutcome {
  readonly applied: readonly ModeChange[];
  readonly numerics: readonly OpNumeric[];
  // Members whose prefix modes changed, as they are now.
  readonly members: readonly Member[];
}

interface Step {
  readonly input: ModeInput;
  readonly by: StoredMember;
  readonly members: Map<string, Member>;
}

// One change: the change as applied, a numeric explaining why not, or null for a silent no-op.
type Result = ModeChange | OpNumeric | null;

function invalid(input: ModeInput, mode: string, arg: string, text: string): OpNumeric {
  return { numeric: ERR.INVALIDMODEPARAM, params: [input.channel, mode, arg === "" ? "*" : arg, text] };
}

// No spaces, commas or controls (they break JOIN), and no leading colon (it breaks the MODE line).
function validKey(key: string): boolean {
  return key.length > 0 && key.length <= KEYLEN && !key.startsWith(":") && [...key].every((char) => char > " " && char !== "," && char !== "\x7f");
}

function prefix(step: Step, { add, mode, arg }: ModeChange): Result {
  const { store, channel } = step.input;
  const nick = arg ?? "";
  const target = store.memberByNick(nick);

  if (target === null) return { numeric: ERR.USERNOTINCHANNEL, params: [nick, channel, "They aren't on that channel"] };

  if (target.modes.includes(mode) === add) return null;

  const modes = [...PREFIX_MODES].filter((held) => (held === mode ? add : target.modes.includes(held))).join("");

  store.put({ ...target, modes });
  step.members.set(target.sid, { sid: target.sid, relay: target.relay, user: target.user, modes, joinedAt: target.joinedAt });

  return { add, mode, arg: target.user.nick };
}

function flag({ input }: Step, { add, mode }: ModeChange): Result {
  const flags = input.store.setting(Setting.Modes) ?? "";

  if (flags.includes(mode) === add) return null;

  input.store.set(Setting.Modes, add ? [...flags, mode].sort().join("") : flags.replace(mode, ""));

  return { add, mode, arg: null };
}

function key({ input }: Step, { add, mode, arg }: ModeChange): Result {
  // Like Ergo, -k and -l always apply and show, set or not.
  if (!add) {
    input.store.set(Setting.Key, null);

    return { add, mode, arg: "*" };
  }

  const value = arg ?? "";

  if (!validKey(value)) return invalid(input, mode, "*", "Invalid key");

  input.store.set(Setting.Key, value);

  return { add, mode, arg: value };
}

function limit({ input }: Step, { add, mode, arg }: ModeChange): Result {
  if (!add) {
    input.store.set(Setting.Limit, null);

    return { add, mode, arg: null };
  }

  const value = arg ?? "";
  const parsed = /^\d{1,9}$/.test(value) ? Number(value) : 0;

  if (parsed <= 0) return invalid(input, mode, value, "Invalid limit");

  input.store.set(Setting.Limit, String(parsed));

  return { add, mode, arg: String(parsed) };
}

function list({ input, by }: Step, { add, mode, arg }: ModeChange): Result {
  const mask = completeMask(arg ?? "");

  // A space or leading colon can't travel as a middle param; drop the change.
  if (/\s/.test(mask) || mask.startsWith(":")) return null;

  const entries = readList(input.store, mode);
  const existing = findMask(entries, mask);

  if (!add) {
    if (existing === undefined) return null;

    writeList(input.store, mode, entries.filter((entry) => entry !== existing));

    return { add, mode, arg: existing.mask };
  }

  if (existing !== undefined) return null;

  if (entries.length >= MAXLIST) return { numeric: ERR.BANLISTFULL, params: [input.channel, mode, "Channel list is full"] };

  const { nick, user, host } = by.user;

  writeList(input.store, mode, [...entries, { mask, by: `${nick}!${user}@${host}`, at: Math.floor(input.now / 1000) }]);

  return { add, mode, arg: mask };
}

// The letter comes from the client (parsed, but any CHANMODES letter): the rest are flags.
function stepFor(mode: string): (step: Step, change: ModeChange) => Result {
  return match(mode)
    .when((letter) => CHANNEL_MODES.prefixes.includes(letter), () => prefix)
    .when((letter) => CHANNEL_MODES.lists.includes(letter), () => list)
    .with(ChannelMode.Key, () => key)
    .with(ChannelMode.Limit, () => limit)
    .otherwise(() => flag);
}

// Applies parsed changes for one sender: ops change anything; anyone may list bans; ops list e and I.
export function applyModes(input: ModeInput): ModeOutcome {
  const { sender, store, channel } = input;
  const applied: ModeChange[] = [];
  const numerics: OpNumeric[] = [];
  const members = new Map<string, Member>();
  const op = sender !== null && sender.modes.includes(MemberMode.Op);
  let denied = false;

  for (const change of input.changes) {

    if (CHANNEL_MODES.lists.includes(change.mode) && change.arg === null) {
      if (op || change.mode === ChannelMode.Ban) numerics.push(...listReplies(store, channel, change.mode));
      else denied = true;

      continue;
    }

    if (sender === null || !op) {
      denied = true;
      continue;
    }

    const result = stepFor(change.mode)({ input, by: sender, members }, change);

    if (result === null) continue;

    if ("numeric" in result) numerics.push(result);
    else applied.push(result);
  }

  if (denied) numerics.push({ numeric: ERR.CHANOPRIVSNEEDED, params: [channel, "You're not channel operator"] });

  return { applied, numerics, members: [...members.values()] };
}
