export interface ModeSpec {
  readonly lists: string;
  readonly always: string;
  readonly onSet: string;
  readonly flags: string;
  readonly prefixes: string;
}

export interface ModeChange {
  readonly add: boolean;
  readonly mode: string;
  readonly arg: string | null;
}

export interface ParsedModes {
  readonly changes: readonly ModeChange[];
  readonly unknown: readonly string[];
}

export const DEFAULT_MODE_SPEC: ModeSpec = {
  lists: "beI",
  always: "k",
  onSet: "l",
  flags: "imnpst",
  prefixes: "ov",
};

// Missing args follow Ergo: a list mode without one is a list query (arg null), "-k" without one is
// still a change (arg null), and a prefix mode or "+k"/"+l" without one is dropped.
export function parseModes(modes: string, args: readonly string[], spec: ModeSpec): ParsedModes {
  const changes: ModeChange[] = [];
  const unknown: string[] = [];
  let add = true;
  let next = 0;

  for (const mode of modes) {
    if (mode === "+" || mode === "-") {
      add = mode === "+";
      continue;
    }

    const arg = args[next] ?? null;

    if (spec.flags.includes(mode) || (spec.onSet.includes(mode) && !add)) {
      changes.push({ add, mode, arg: null });
    } else if (spec.lists.includes(mode) || (spec.always.includes(mode) && !add)) {
      if (arg !== null) next++;
      changes.push({ add, mode, arg });
    } else if (spec.prefixes.includes(mode) || spec.always.includes(mode) || spec.onSet.includes(mode)) {
      if (arg === null) continue;
      next++;
      changes.push({ add, mode, arg });
    } else {
      unknown.push(mode);
    }
  }

  return { changes, unknown };
}

export function formatModes(changes: readonly ModeChange[]): readonly string[] {
  if (changes.length === 0) return [];

  let letters = "";
  let current: boolean | null = null;
  const args: string[] = [];

  for (const change of changes) {
    if (change.add !== current) {
      letters += change.add ? "+" : "-";
      current = change.add;
    }

    letters += change.mode;

    if (change.arg !== null) args.push(change.arg);
  }

  return [letters, ...args];
}
