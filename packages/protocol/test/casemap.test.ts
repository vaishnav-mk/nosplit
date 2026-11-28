import { describe, expect, it } from "vitest";
import { fold } from "../src/index.ts";

describe("fold", () => {
  it("defaults to ascii and only folds A-Z", () => {
    expect(fold("NiCK[]\\^")).toBe("nick[]\\^");
    expect(fold("ÀÉ")).toBe("ÀÉ");
    expect(fold("İ")).toBe("İ");
  });

  it("folds []\\^ to {}|~ under rfc1459", () => {
    expect(fold("NiCK[]\\^", "rfc1459")).toBe("nick{}|~");
    expect(fold("{}|~", "rfc1459")).toBe("{}|~");
  });

  it("is idempotent", () => {
    const value = "A[B]\\C^D";

    expect(fold(fold(value, "rfc1459"), "rfc1459")).toBe(fold(value, "rfc1459"));
    expect(fold(fold(value))).toBe(fold(value));
  });
});
