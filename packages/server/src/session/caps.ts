import { message } from "@nosplit/protocol";

import type { Context } from "./context.ts";

// The capabilities we offer, in CAP LS order, with the value 302 clients see ("" for none).
// Add one line for a cap, then decide its effect in render.ts.
export const CAPS: ReadonlyMap<string, string> = new Map([
  ["account-notify", ""],
  ["account-tag", ""],
  ["away-notify", ""],
  ["batch", ""],
  ["cap-notify", ""],
  ["draft/account-registration", "before-connect,min-password-length=8,max-password-length=300"],
  ["draft/chathistory", ""],
  ["draft/no-implicit-names", ""],
  ["echo-message", ""],
  ["extended-join", ""],
  ["invite-notify", ""],
  ["labeled-response", ""],
  ["message-tags", ""],
  ["multi-prefix", ""],
  ["sasl", "PLAIN"],
  ["server-time", ""],
  ["setname", ""],
  ["userhost-in-names", ""],
]);

// Caps a 302 client gets without asking (https://ircv3.net/specs/extensions/capability-negotiation#cap-notify).
export const IMPLICIT_302: readonly string[] = ["cap-notify"];

// The CAP LS list: values only for CAP LS 302 and later.
// shortcut: one line, fine while the list stays under ~400 bytes; split with "CAP * LS *" (302 only) past that.
export function capList(version: number, names: Iterable<string> = CAPS.keys()): string {
  return [...names].map((name) => (version >= 302 && CAPS.get(name) ? `${name}=${CAPS.get(name)}` : name)).join(" ");
}

// Applies a CAP REQ atomically: the new set, or null to NAK the whole request.
export function requestCaps(enabled: ReadonlySet<string>, request: string): Set<string> | null {
  const next = new Set(enabled);

  for (const token of request.split(" ")) {
    if (token === "") continue;

    const remove = token.startsWith("-");
    const name = remove ? token.slice(1) : token;

    if (!CAPS.has(name)) return null;

    if (remove) next.delete(name);
    else next.add(name);
  }

  return next;
}

// Caps appearing (NEW) or going away (DEL) at runtime, e.g. sasl while the account store is down.
// Only cap-notify clients hear of it; DEL also disables the caps for this client.
export function capNotify(ctx: Context, sub: "NEW" | "DEL", names: readonly string[]): void {
  const { state } = ctx;

  if (sub === "DEL") for (const name of names) state.caps.delete(name);

  if (state.caps.has("cap-notify")) {
    ctx.send(message("CAP", [state.target, sub, sub === "DEL" ? names.join(" ") : capList(state.capVersion, names)], ctx.server.name));
  }
}
