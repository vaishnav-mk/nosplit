import { readFileSync } from "node:fs";

import type { Message } from "@nosplit/protocol";
import * as v from "valibot";

// A deliberate difference: drop matching lines on both sides, or mask some of their parameters.
// Rules apply to both targets, so an oracle-vs-oracle run stays at zero diffs.
export const RuleAction = { Drop: "drop", Mask: "mask" } as const;

export type RuleAction = (typeof RuleAction)[keyof typeof RuleAction];

const RuleSchema = v.object({
  command: v.pipe(v.string(), v.minLength(1)),
  action: v.enum(RuleAction),
  params: v.optional(v.array(v.pipe(v.number(), v.integer(), v.minValue(0))), []),
  match: v.optional(v.string()),
  reason: v.pipe(v.string(), v.minLength(10)),
});

const AllowlistSchema = v.object({ rules: v.array(RuleSchema) });

export type Rule = v.InferOutput<typeof RuleSchema>;

export function loadAllowlist(path: string): Rule[] {
  return v.parse(AllowlistSchema, JSON.parse(readFileSync(path, "utf8"))).rules;
}

function applies(rule: Rule, m: Message): boolean {
  return rule.command === m.command && (rule.match === undefined || new RegExp(rule.match, "u").test(m.params.join(" ")));
}

export function dropped(m: Message, rules: readonly Rule[]): boolean {
  return rules.some((rule) => rule.action === RuleAction.Drop && applies(rule, m));
}

export function maskedParams(m: Message, rules: readonly Rule[]): ReadonlySet<number> {
  return new Set(rules.values().filter((rule) => rule.action === RuleAction.Mask && applies(rule, m)).flatMap((rule) => rule.params));
}
