export const Casemapping = { Ascii: "ascii", Rfc1459: "rfc1459" } as const;

export type Casemapping = (typeof Casemapping)[keyof typeof Casemapping];

// rfc1459 treats []\^ as the uppercase of {}|~; every pair is 32 apart, like A-Z and a-z.
const UPPER: Readonly<Record<Casemapping, RegExp>> = {
  [Casemapping.Ascii]: /[A-Z]/g,
  [Casemapping.Rfc1459]: /[A-Z[\]\\^]/g,
};

export function fold(value: string, casemapping: Casemapping = Casemapping.Ascii): string {
  return value.replace(UPPER[casemapping], (char) => String.fromCharCode(char.charCodeAt(0) + 32));
}
