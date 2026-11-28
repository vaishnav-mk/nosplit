import { format, message } from "@nosplit/protocol";
import type { Message } from "@nosplit/protocol";

import type { Line } from "./normalise.ts";

const LUSERS = new Set(["250", "251", "252", "253", "254", "255", "265", "266"]);
const MOTD = new Set(["375", "372", "376", "422"]);

// CAP LS (possibly multi-line with 302) is a capability set, like ISUPPORT: compared as a block.
const command = (line: Line | undefined): string => {
  const m = line?.message;

  return m?.command === "CAP" && m.params[1] === "LS" ? "CAP LS" : (m?.command ?? "");
};

function synthetic(first: Line, m: Message): Line {
  return { step: first.step, text: format(m), message: m };
}

// Collapses runs whose content or order is legitimately server-specific:
// ISUPPORT token sets, LUSERS and MOTD text, the order of names in NAMES and of rows in WHO.
export function collapseBlocks(lines: readonly Line[]): Line[] {
  const out: Line[] = [];
  let i = 0;

  while (i < lines.length) {
    const first = lines[i];

    if (first === undefined) {
      break;
    }

    const cmd = command(first);
    const target = first.message?.params[0] ?? "*";
    const channel = first.message?.params[2];

    const sameRun = (line: Line | undefined): boolean => {
      const next = command(line);

      if (cmd === "353") {
        return next === "353" && line?.message?.params[2] === channel;
      }

      return LUSERS.has(cmd) ? LUSERS.has(next) : MOTD.has(cmd) ? MOTD.has(next) : next === cmd;
    };

    let end = i + 1;

    if (["005", "CAP LS", "352", "354", "353"].includes(cmd) || LUSERS.has(cmd) || MOTD.has(cmd)) {
      while (end < lines.length && sameRun(lines[end])) {
        end += 1;
      }
    }

    const run = lines.slice(i, end);

    if (cmd === "005") {
      out.push(synthetic(first, message("005", [target, "<isupport>"], "<server>")));
    } else if (cmd === "CAP LS") {
      out.push(synthetic(first, message("CAP", [target, "LS", "<caps>"], "<server>")));
    } else if (LUSERS.has(cmd)) {
      out.push(synthetic(first, message("<lusers>", [target], "<server>")));
    } else if (MOTD.has(cmd)) {
      out.push(synthetic(first, message("<motd>", [target], "<server>")));
    } else if (cmd === "353") {
      const names = run.flatMap((line) => (line.message?.params.at(-1) ?? "").split(" ").filter((name) => name !== "")).sort();
      const params = first.message?.params.slice(0, -1) ?? [];
      out.push(synthetic(first, message("353", [...params, names.join(" ")], first.message?.source ?? null, first.message?.tags)));
    } else {
      out.push(...run.toSorted((a, b) => a.text.localeCompare(b.text)));
    }

    i = end;
  }

  return out;
}
