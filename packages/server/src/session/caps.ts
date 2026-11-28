// The capabilities we offer, in CAP LS order. Add a cap here, then decide its effect in render.ts.
export const CAPS: readonly string[] = [
  "cap-notify",
  "echo-message",
  "extended-join",
  "message-tags",
  "multi-prefix",
  "server-time",
  "userhost-in-names",
];

const OFFERED: ReadonlySet<string> = new Set(CAPS);

// Caps a 302 client gets without asking (https://ircv3.net/specs/extensions/capability-negotiation#cap-notify).
export const IMPLICIT_302: readonly string[] = ["cap-notify"];

// Applies a CAP REQ atomically: the new set, or null to NAK the whole request.
export function requestCaps(enabled: ReadonlySet<string>, request: string): Set<string> | null {
  const next = new Set(enabled);

  for (const token of request.split(" ")) {
    if (token === "") continue;

    const remove = token.startsWith("-");
    const name = remove ? token.slice(1) : token;

    if (!OFFERED.has(name)) return null;

    if (remove) next.delete(name);
    else next.add(name);
  }

  return next;
}
