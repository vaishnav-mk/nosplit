// Cloudflare's logo as pixels, two to a character cell: "#" is the orange cloud, "+" the amber one.
const PIXELS = [
  "                     ########",
  "                    ##########",
  "                  ##############",
  "                 ################",
  "                 ################",
  "                ##################",
  "                ##################",
  "          ########################",
  "         ##########################",
  "        ###########################  +++",
  "        ########################### +++++",
  "        ########################## +++++++",
  "        ######################     +++++++",
  "        ##################     ### +++++++",
  "        ##########        ####### ++++++++++++",
  "        ######      ############# ++++++++++++",
  "        ######################### ++++++++++++",
  "",
];

// Whole class names, so Tailwind's scan finds them.
const FG = new Map([
  ["#", "text-term-orange"],
  ["+", "text-term-amber"],
]);

const BG = new Map([
  ["#", "bg-term-orange"],
  ["+", "bg-term-amber"],
]);

export interface Cell {
  readonly text: string;
  readonly fg: string;
  readonly bg: string;
}

/** Pairs of pixel rows as half blocks: ▀ takes the top pixel's colour, its background the bottom one's. Runs merge. */
export function halfBlocks(pixels: readonly string[]): Cell[][] {
  const width = Math.max(...pixels.map((row) => row.length));
  const rows: Cell[][] = [];

  for (let y = 0; y < pixels.length; y += 2) {
    const top = (pixels[y] ?? "").padEnd(width);
    const bottom = (pixels[y + 1] ?? "").padEnd(width);
    const cells: Cell[] = [];

    for (let x = 0; x < width; x++) {
      const [t = " ", b = " "] = [top[x], bottom[x]];
      const cell = t === " " ? { text: b === " " ? " " : "▄", fg: FG.get(b) ?? "", bg: "" } : { text: t === b ? "█" : "▀", fg: FG.get(t) ?? "", bg: t === b ? "" : (BG.get(b) ?? "") };
      const last = cells.at(-1);

      if (last && last.fg === cell.fg && last.bg === cell.bg) cells[cells.length - 1] = { ...last, text: last.text + cell.text };
      else cells.push(cell);
    }

    rows.push(cells);
  }

  return rows;
}

const LOGO = halfBlocks(PIXELS);

export function CloudflareLogo() {
  return (
    <pre role="img" aria-label="Cloudflare logo" className="my-[1.3em] font-term leading-[0.9]">
      {LOGO.map((cells, y) => (
        <div key={y} aria-hidden="true">
          {cells.map((cell, x) => (
            <span key={x} className={`${cell.fg} ${cell.bg}`}>
              {cell.text}
            </span>
          ))}
        </div>
      ))}
    </pre>
  );
}
