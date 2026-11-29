import { describe, expect, it } from "vitest";

import { assert, defined, InvariantError } from "../src/index.ts";

describe("invariant", () => {
  it("passes a holding condition and returns defined values", () => {
    expect(() => assert(true, "never")).not.toThrow();
    expect(defined(0, "zero is defined")).toBe(0);
  });

  it("throws InvariantError with the message", () => {
    expect(() => assert(false, "relay must exist")).toThrow(InvariantError);
    expect(() => defined(undefined, "member must exist")).toThrow("member must exist");
  });
});
