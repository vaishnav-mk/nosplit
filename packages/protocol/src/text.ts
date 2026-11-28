// Lone surrogates count 3 bytes, matching TextEncoder's U+FFFD replacement.
function codePointBytes(codePoint: number): number {
  if (codePoint < 0x80) return 1;

  if (codePoint < 0x800) return 2;

  if (codePoint < 0x10000) return 3;

  return 4;
}

export function utf8Length(value: string): number {
  let bytes = 0;

  for (const char of value) bytes += codePointBytes(char.codePointAt(0) ?? 0);

  return bytes;
}

// Splits at the last space that fits (the space itself is dropped), else at the last whole code point.
// Every chunk holds at least one code point, so a maxBytes below 4 cannot loop forever.
export function splitText(text: string, maxBytes: number): readonly string[] {
  const chunks: string[] = [];
  let rest = text;

  while (utf8Length(rest) > maxBytes) {
    let bytes = 0;
    let cut = 0;
    let space = -1;

    for (const char of rest) {
      const size = codePointBytes(char.codePointAt(0) ?? 0);

      if (char === " " && cut > 0) space = cut;

      if (bytes + size > maxBytes && cut > 0) break;
      bytes += size;
      cut += char.length;
    }

    const end = space === -1 ? cut : space;

    chunks.push(rest.slice(0, end));
    rest = rest.slice(space === -1 ? cut : space + 1);
  }

  if (rest !== "" || chunks.length === 0) chunks.push(rest);

  return chunks;
}
