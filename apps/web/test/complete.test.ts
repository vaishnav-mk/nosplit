import { describe, expect, it } from "vitest";
import { complete } from "../src/irc/input/complete.ts";

describe("complete", () => {
  const candidates = ["alice", "alfred", "bob", "#nosplit"];

  it("adds ': ' at line start and cycles through matches", () => {
    const first = complete({ value: "al", cursor: 2, candidates, previous: null });
    expect(first?.value).toBe("alice: ");
    const second = complete({ value: first?.value ?? "", cursor: first?.cursor ?? 0, candidates, previous: first ?? null });
    expect(second?.value).toBe("alfred: ");
  });

  it("completes mid-line with a space and keeps the rest", () => {
    expect(complete({ value: "hi b there", cursor: 4, candidates, previous: null })?.value).toBe("hi bob there");
    expect(complete({ value: "join #no", cursor: 8, candidates, previous: null })?.value).toBe("join #nosplit ");
    expect(complete({ value: "zz", cursor: 2, candidates, previous: null })).toBeNull();
  });
});
