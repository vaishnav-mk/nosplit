import { Casemapping, fold } from "./casemap.ts";

// Iterative glob match with single-star backtracking: O(mask * subject) worst case, no regex, no ReDoS.
export function matchMask(mask: string, subject: string, casemapping: Casemapping = Casemapping.Ascii): boolean {
  const pattern = Array.from(fold(mask, casemapping));
  const text = Array.from(fold(subject, casemapping));
  let p = 0;
  let t = 0;
  let star = -1;
  let resume = 0;

  while (t < text.length) {
    if (p < pattern.length && (pattern[p] === "?" || (pattern[p] !== "*" && pattern[p] === text[t]))) {
      p++;
      t++;
    } else if (p < pattern.length && pattern[p] === "*") {
      star = p++;
      resume = t;
    } else if (star !== -1) {
      p = star + 1;
      t = ++resume;
    } else {
      return false;
    }
  }

  while (pattern[p] === "*") p++;

  return p === pattern.length;
}

export function completeMask(value: string): string {
  const at = value.indexOf("@");
  const userhost = at === -1 ? value : value.slice(0, at);
  const host = at === -1 ? "*" : value.slice(at + 1) || "*";
  const bang = userhost.indexOf("!");

  if (bang === -1) {
    return at === -1 ? `${userhost || "*"}!*@*` : `*!${userhost || "*"}@${host}`;
  }

  return `${userhost.slice(0, bang) || "*"}!${userhost.slice(bang + 1) || "*"}@${host}`;
}
