export interface Span {
  readonly text: string;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly strike: boolean;
  readonly monospace: boolean;
  readonly reverse: boolean;
  readonly fg: number | null;
  readonly bg: number | null;
}

// Span.fg/bg hold a mIRC colour index (0-99) or, for \x04 hex colours, HEX_COLOUR + 0xRRGGBB.
export const HEX_COLOUR = 0x1000000;

const Toggle = { Bold: "bold", Italic: "italic", Underline: "underline", Strike: "strike", Monospace: "monospace", Reverse: "reverse" } as const;

type Toggle = (typeof Toggle)[keyof typeof Toggle];

type Style = { -readonly [K in keyof Span]: Span[K] };

const TOGGLES: ReadonlyMap<string, Toggle> = new Map([
  ["\x02", Toggle.Bold],
  ["\x1d", Toggle.Italic],
  ["\x1f", Toggle.Underline],
  ["\x1e", Toggle.Strike],
  ["\x11", Toggle.Monospace],
  ["\x16", Toggle.Reverse],
]);

const PLAIN: Span = {
  text: "",
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  monospace: false,
  reverse: false,
  fg: null,
  bg: null,
};

const MIRC_COLOUR = /^(\d{1,2})(?:,(\d{1,2}))?/;
const HEX = /^([0-9a-fA-F]{6})(?:,([0-9a-fA-F]{6}))?/;

// Colour codes follow https://modern.ircdocs.horse/formatting: a code with no valid colour after it
// resets both colours, and a comma is only consumed when a background colour follows it.
export function parseFormatting(text: string): readonly Span[] {
  const spans: Span[] = [];
  const style: Style = { ...PLAIN };
  let index = 0;

  while (index < text.length) {
    const char = text.charAt(index);
    const toggle = TOGGLES.get(char);
    const isControl = toggle !== undefined || char === "\x0f" || char === "\x03" || char === "\x04";

    if (!isControl) {
      style.text += char;
      index++;
      continue;
    }

    if (style.text !== "") spans.push({ ...style });
    style.text = "";
    index++;

    if (toggle !== undefined) {
      style[toggle] = !style[toggle];
    } else if (char === "\x0f") {
      Object.assign(style, PLAIN);
    } else {
      const hex = char === "\x04";
      const match = (hex ? HEX : MIRC_COLOUR).exec(text.slice(index, index + 13));
      const radix = hex ? 16 : 10;
      const offset = hex ? HEX_COLOUR : 0;

      style.fg = match?.[1] === undefined ? null : offset + Number.parseInt(match[1], radix);

      if (match?.[2] !== undefined) style.bg = offset + Number.parseInt(match[2], radix);
      else if (match === null) style.bg = null;
      index += match?.[0].length ?? 0;
    }
  }

  if (style.text !== "") spans.push({ ...style });

  return spans;
}

export function stripFormatting(text: string): string {
  return parseFormatting(text)
    .map((span) => span.text)
    .join("");
}
