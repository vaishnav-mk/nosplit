import { fold, isValidNick } from "@nosplit/protocol";

import { fromBase64 } from "../../objects/account/password.ts";
import { NICKLEN } from "../../shared/irc/limits.ts";
import type { Credentials } from "../../wire/accounts.ts";

// https://ircv3.net/specs/extensions/sasl-3.1#the-authenticate-command
export const MECHANISMS = "PLAIN";
const CHUNK = 400;

// Longest PLAIN response we accept, base64: two names and a 300-byte password fit with room to spare.
const MAX_RESPONSE = 1600;

// Failed logins (SASL, IDENTIFY, OPER) per session before it refuses attempts for the rest of the window.
const SESSION_FAILURES = 5;
const SESSION_WINDOW_MS = 60_000;

export const SaslStepKind = {
  Challenge: "challenge",
  More: "more",
  Unknown: "unknown",
  Fail: "fail",
  TooLong: "toolong",
  Aborted: "aborted",
  Plain: "plain",
} as const;

export type SaslStepKind = (typeof SaslStepKind)[keyof typeof SaslStepKind];

export type SaslStep =
  | { readonly kind: typeof SaslStepKind.Challenge }
  | { readonly kind: typeof SaslStepKind.More }
  | { readonly kind: typeof SaslStepKind.Unknown }
  | { readonly kind: typeof SaslStepKind.Fail }
  | { readonly kind: typeof SaslStepKind.TooLong }
  | { readonly kind: typeof SaslStepKind.Aborted }
  | { readonly kind: typeof SaslStepKind.Plain; readonly credentials: Credentials };

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });

// PLAIN is authzid NUL authcid NUL passwd (RFC 4616). Null for anything malformed, empty or acting as someone else.
function plain(bytes: Uint8Array): Credentials | null {
  let text: string;

  try {
    text = utf8.decode(bytes);
  } catch {
    return null;
  }

  const [authzid, name, password, ...extra] = text.split("\0");

  if (authzid === undefined || name === undefined || password === undefined || extra.length > 0) return null;

  if (password === "" || !isValidNick(name, NICKLEN) || (authzid !== "" && fold(authzid) !== fold(name))) return null;

  return { name, password };
}

// One session's authentication state: the SASL exchange in progress and its recent failed logins.
export class Auth {
  #mechanism: string | null = null;
  #response = "";
  #failures: number[] = [];

  // One AUTHENTICATE parameter in, what to answer out.
  authenticate(param: string): SaslStep {
    if (param === "*") return this.#end({ kind: SaslStepKind.Aborted });

    if (this.#mechanism === null) {
      if (param.toUpperCase() !== MECHANISMS) return { kind: SaslStepKind.Unknown };

      this.#mechanism = MECHANISMS;

      return { kind: SaslStepKind.Challenge };
    }

    if (param.length > CHUNK) return this.#end({ kind: SaslStepKind.TooLong });

    if (param !== "+") this.#response += param;

    if (this.#response.length > MAX_RESPONSE) return this.#end({ kind: SaslStepKind.Fail });

    if (param.length === CHUNK) return { kind: SaslStepKind.More };

    const bytes = fromBase64(this.#response);
    const credentials = bytes === null ? null : plain(bytes);

    return this.#end(credentials === null ? { kind: SaslStepKind.Fail } : { kind: SaslStepKind.Plain, credentials });
  }

  #end(step: SaslStep): SaslStep {
    this.#mechanism = null;
    this.#response = "";

    return step;
  }

  throttled(now: number): boolean {
    this.#failures = this.#failures.filter((at) => now - at < SESSION_WINDOW_MS);

    return this.#failures.length >= SESSION_FAILURES;
  }

  failed(now: number): void {
    this.#failures = [...this.#failures.filter((at) => now - at < SESSION_WINDOW_MS), now];
  }
}
