import { describe, expect, it } from "vitest";
import { halfBlocks } from "../src/classic/CloudflareLogo.tsx";

describe("half-block logo", () => {
  it("packs two pixel rows per line and merges runs of one colour", () => {
    expect(halfBlocks(["##+ ", "#++ "])).toEqual([
      [
        { text: "█", fg: "text-term-orange", bg: "" },
        { text: "▀", fg: "text-term-orange", bg: "bg-term-amber" },
        { text: "█", fg: "text-term-amber", bg: "" },
        { text: " ", fg: "", bg: "" },
      ],
    ]);
  });

  it("uses a lower half block when only the bottom pixel is set, and pads an odd last row", () => {
    expect(halfBlocks([" ", "#", "+"])).toEqual([[{ text: "▄", fg: "text-term-orange", bg: "" }], [{ text: "▀", fg: "text-term-amber", bg: "" }]]);
  });
});
