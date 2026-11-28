// 13 tokens + "<client>" + ":are supported by this server" stays within the 15 param limit.
const TOKENS_PER_LINE = 13;

export function isupportLines(tokens: readonly string[]): readonly (readonly string[])[] {
  const lines: (readonly string[])[] = [];

  for (let start = 0; start < tokens.length; start += TOKENS_PER_LINE) {
    lines.push(tokens.slice(start, start + TOKENS_PER_LINE));
  }

  return lines;
}
