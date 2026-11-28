import { memo, type CSSProperties } from "react";
import { HEX_COLOUR, parseFormatting, type Span } from "@nosplit/protocol";

const BASE = ["#ffffff", "#000000", "#00007f", "#009300", "#ff0000", "#7f0000", "#9c009c", "#fc7f00", "#ffff00", "#00fc00", "#009393", "#00ffff", "#0000fc", "#ff00ff", "#7f7f7f", "#d2d2d2"];

const EXTENDED =
  "470000 472100 474700 324700 004700 00472c 004747 002747 000047 2e0047 470047 47002a 740000 743a00 747400 517400 007400 007449 007474 004074 000074 4b0074 740074 740045 b50000 b56300 b5b500 7db500 00b500 00b571 00b5b5 0063b5 0000b5 7500b5 b500b5 b5006b ff0000 ff8c00 ffff00 b2ff00 00ff00 00ffa0 00ffff 008cff 0000ff a500ff ff00ff ff0098 ff5959 ffb459 ffff71 cfff60 6fff6f 65ffc9 6dffff 59b4ff 5959ff c459ff ff66ff ff59bc ff9c9c ffd39c ffff9c e2ff9c 9cff9c 9cffdb 9cffff 9cd3ff 9c9cff dc9cff ff9cff ff94d3 000000 131313 282828 363636 4d4d4d 656565 818181 9f9f9f bcbcbc e2e2e2 ffffff";

const PALETTE = [...BASE, ...EXTENDED.split(" ").map((hex) => `#${hex}`)];

/** `lift` lets the skin swap colours that vanish as text on its background (see styles.css). */
function colour(value: number | null, lift: boolean): string | undefined {
  if (value === null) return undefined;

  if (value >= HEX_COLOUR) return `#${(value - HEX_COLOUR).toString(16).padStart(6, "0")}`;

  return lift && value < BASE.length ? `var(--mirc-${value}, ${BASE[value]})` : PALETTE[value];
}

function style(span: Span): CSSProperties {
  const fg = colour(span.fg, !span.reverse),
    bg = colour(span.bg, span.reverse);

  const decoration = [span.underline ? "underline" : "", span.strike ? "line-through" : ""].join(" ").trim();

  return {
    color: span.reverse ? (bg ?? "var(--irc-bg)") : fg,
    backgroundColor: span.reverse ? (fg ?? "currentColor") : bg,
    fontWeight: span.bold ? 700 : undefined,
    fontStyle: span.italic ? "italic" : undefined,
    textDecoration: decoration || undefined,
    fontFamily: span.monospace ? "var(--font-term)" : undefined,
  };
}

const URL = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/;

interface TextProps {
  readonly text: string;
}

function Linked({ text }: TextProps) {
  return text.split(URL).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/** Text with mIRC formatting (colours, bold, italic, underline, strike, reverse) and clickable links. */
export const Formatted = memo(function Formatted({ text }: TextProps) {
  return parseFormatting(text).map((span, i) => (
    <span key={i} style={style(span)}>
      <Linked text={span.text} />
    </span>
  ));
});
