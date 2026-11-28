import { describe, expect, it } from "vitest";
import { isupportLines } from "../src/index.ts";

describe("isupportLines", () => {
  it("chunks tokens by 13", () => {
    const tokens = Array.from({ length: 27 }, (_, index) => `T${index}`);
    const lines = isupportLines(tokens);

    expect(lines.map((line) => line.length)).toEqual([13, 13, 1]);
    expect(lines.flat()).toEqual(tokens);
    expect(isupportLines([])).toEqual([]);
  });
});

