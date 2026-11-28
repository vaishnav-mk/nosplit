export type Casemapping = "ascii" | "rfc1459";

// rfc1459 treats []\^ as the uppercase of {}|~; every pair is 32 apart, like A-Z and a-z.
const UPPER: Readonly<Record<Casemapping, RegExp>> = {
  ascii: /[A-Z]/g,
  rfc1459: /[A-Z[\]\\^]/g,
};

export function fold(value: string, casemapping: Casemapping = "ascii"): string {
  return value.replace(UPPER[casemapping], (char) => String.fromCharCode(char.charCodeAt(0) + 32));
}
