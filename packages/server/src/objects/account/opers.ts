import { fold } from "@nosplit/protocol";

import { checkPassword } from "./password.ts";

// Optional secret: wrangler types only lists required ones, and Workers without operators run fine.
declare global {
  interface Env {
    readonly NOSPLIT_OPERS?: string;
  }
}

// NOSPLIT_OPERS holds "name:hash" entries separated by whitespace or commas, hashes as password.ts writes them.
// A missing operator costs the same derivation as a wrong password.
export function checkOper(opers: string, name: string, password: string): Promise<boolean> {
  const wanted = fold(name);
  const entry = opers.split(/[\s,]+/).find((candidate) => fold(candidate.slice(0, candidate.indexOf(":"))) === wanted && candidate.indexOf(":") > 0);

  return checkPassword(password, entry === undefined ? null : entry.slice(entry.indexOf(":") + 1));
}
