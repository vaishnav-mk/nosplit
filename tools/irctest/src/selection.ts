import { readFileSync } from "node:fs";

import * as v from "valibot";

const Reasoned = { reason: v.pipe(v.string(), v.minLength(1)) };

const SelectionSchema = v.object({
  about: v.string(),
  includeMarkers: v.array(v.object({ marker: v.string(), ...Reasoned })),
  includeFiles: v.array(v.object({ file: v.string(), ...Reasoned })),
  excludeMarkers: v.array(v.object({ marker: v.string(), ...Reasoned })),
  excludeTests: v.array(v.object({ prefix: v.string(), ...Reasoned })),
});

export type Selection = v.InferOutput<typeof SelectionSchema>;

export function loadSelection(path: string): Selection {
  return v.parse(SelectionSchema, JSON.parse(readFileSync(path, "utf8")));
}

export interface Collection {
  readonly marker: string;
  readonly paths: readonly string[];
}

// Two pytest collections whose union is the important set. pytest -m identifiers may contain - and /.
export function collections(selection: Selection): readonly Collection[] {
  const exclude = `not (${selection.excludeMarkers.map((entry) => entry.marker).join(" or ")})`;
  const include = selection.includeMarkers.map((entry) => entry.marker).join(" or ");

  return [
    { marker: `(${include}) and ${exclude}`, paths: ["irctest/server_tests"] },
    { marker: exclude, paths: selection.includeFiles.map((entry) => entry.file) },
  ];
}

export function isExcluded(selection: Selection, id: string): boolean {
  return selection.excludeTests.some((entry) => id.startsWith(entry.prefix));
}
