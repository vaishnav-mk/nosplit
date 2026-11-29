import { format, message, parse } from "@nosplit/protocol";
import type { Message } from "@nosplit/protocol";

import type { Rule } from "./allowlist.ts";
import { dropped, maskedParams } from "./allowlist.ts";
import { collapseBlocks } from "./blocks.ts";
import { CLOSED } from "./types.ts";
import type { Recorded, Transcript } from "./types.ts";

export interface Line {
  readonly step: number;
  readonly text: string;
  readonly message: Message | null;
}

const MASKED_TAGS = new Set(["time", "msgid", "batch"]);
const REGISTRATION_TEXT = new Set(["002", "003", "004"]);

// Numerics whose last parameter is human-readable text, not data. Their wording is the server's choice.
const TEXT_NUMERICS = new Set(["001", "305", "306", "315", "318", "321", "323", "331", "347", "349", "366", "368", "369", "374", "376", "381", "391", "396", "422"]);

// Commands whose parameters carry user text, where an "@" is not a host separator.
const USER_TEXT = new Set(["PRIVMSG", "NOTICE", "TOPIC", "PART", "QUIT", "KICK", "ERROR", "AWAY", "SETNAME"]);



function normaliseParam(param: string, index: number, m: Message, server: string): string {
  const last = index === m.params.length - 1;

  if (server !== "" && param === server) {
    return "<server>";
  }

  // BATCH +id / -id: reference ids are the server's choice, like the batch tag that is masked to match them.
  if (m.command === "BATCH" && index === 0) {
    return `${param.slice(0, 1)}*`;
  }

  if (REGISTRATION_TEXT.has(m.command) && index > 0) {
    return "<text>";
  }

  if (last && index > 0 && /^\d{3}$/u.test(m.command) && (TEXT_NUMERICS.has(m.command) || /^[45]/u.test(m.command))) {
    return "<text>";
  }

  if (/^\d{9,11}$/u.test(param)) {
    return "<ts>";
  }

  // WHOIS channel list order is unspecified (Ergo's varies run to run).
  if (m.command === "319" && last) {
    return param.split(" ").filter((channel) => channel !== "").sort().join(" ");
  }

  if (m.command === "317" && index === 2) {
    return "<idle>";
  }

  // Cloaked hosts: WHO (352) and WHOIS/WHOWAS (311, 314) carry the host as its own parameter.
  if (index === 3 && ["311", "314", "352"].includes(m.command)) {
    return "<host>";
  }

  return USER_TEXT.has(m.command) ? param : param.replace(/(?<=\S)@[^\s,]+/gu, "@<host>");
}

function normaliseSource(source: string | null, server: string): string | null {
  if (source === null || (server !== "" && source === server)) {
    return source === null ? null : "<server>";
  }

  return source.replace(/@.*$/u, "@<host>");
}

export function normaliseMessage(m: Message, server: string, rules: readonly Rule[]): Message | null {
  if (dropped(m, rules)) {
    return null;
  }

  const masked = maskedParams(m, rules);
  const tags = new Map([...m.tags].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, MASKED_TAGS.has(key) ? "*" : value]));
  const params = m.params.map((param, index) => (masked.has(index) ? "<allowed>" : normaliseParam(param, index, m, server)));

  return message(m.command, params, normaliseSource(m.source, server), tags);
}

export function normaliseTranscript(transcript: Transcript, rules: readonly Rule[]): Line[] {
  const lines: Line[] = [];

  for (const recorded of transcript.lines) {
    const line = normaliseLine(recorded, transcript.serverName, rules);

    if (line !== null) {
      lines.push(line);
    }
  }

  return collapseBlocks(lines);
}

function normaliseLine(recorded: Recorded, server: string, rules: readonly Rule[]): Line | null {
  const parsed = recorded.line === CLOSED ? null : parse(recorded.line);

  if (parsed === null) {
    return { step: recorded.step, text: recorded.line, message: null };
  }

  const normalised = normaliseMessage(parsed, server, rules);

  return normalised === null ? null : { step: recorded.step, text: format(normalised), message: normalised };
}
