import { describe, expect, it } from "vitest";

import { compareClient } from "../src/compare.ts";
import { generateScenario } from "../src/generate.ts";
import { normaliseTranscript } from "../src/normalise.ts";
import type { Rule } from "../src/allowlist.ts";
import type { Transcript } from "../src/types.ts";

const transcript = (serverName: string, lines: readonly string[]): Transcript => ({ client: "a", serverName, lines: lines.map((line, i) => ({ step: i < 3 ? 0 : 1, line })) });
const texts = (t: Transcript, rules: readonly Rule[] = []): string[] => normaliseTranscript(t, rules).map((line) => line.text);

describe("normalise", () => {
  it("masks server names, hosts, timestamps, msgids and error text", () => {
    const a = transcript("irc.one", [
      ":irc.one 001 me :Welcome to One me",
      ":irc.one 005 me A=1 B :are supported",
      ":irc.one 005 me C :are supported",
      "@time=2026-01-01T00:00:00.000Z;msgid=x1 :you!u@cloak.one PRIVMSG #c :hi user@example",
      ":irc.one 333 me #c you 1795900000",
      ":irc.one 401 me ghost :No such nick/channel",
    ]);

    const b = transcript("two.example", [
      ":two.example 001 me :Hi there me",
      ":two.example 005 me Z=9 :are supported",
      "@msgid=y2;time=2026-02-02T00:00:00.000Z :you!u@abc.two PRIVMSG #c :hi user@example",
      ":two.example 333 me #c you 1795911111",
      ":two.example 401 me ghost :No such nick",
    ]);

    expect(texts(a)).toEqual(texts(b));
    expect(texts(a)[2]).toBe("@msgid=*;time=* :you!u@<host> PRIVMSG #c :hi user@example");
  });

  it("masks BATCH reference ids, not just the batch tag", () => {
    const a = transcript("s", [":s 001 me :hi", ":s BATCH +7f3a chathistory #c", "@batch=7f3a :you!u@h PRIVMSG #c :x", ":s BATCH -7f3a"]);
    const b = transcript("s", [":s 001 me :hi", ":s BATCH +1 chathistory #c", "@batch=1 :you!u@h2 PRIVMSG #c :x", ":s BATCH -1"]);

    expect(texts(a)).toEqual(texts(b));
    expect(texts(a)[1]).toBe(":<server> BATCH +* chathistory #c");
  });

  it("sorts NAMES across lines and WHO rows, collapses MOTD and LUSERS", () => {
    const a = transcript("s", [":s 375 me :- s motd", ":s 372 me :- hi", ":s 376 me :End", ":s 251 me :x", ":s 353 me = #c :b @a", ":s 353 me = #c :c", ":s 366 me #c :End", ":s 352 me #c u h s b H :0 B", ":s 352 me #c u h s a H :0 A"]);
    const b = transcript("s", [":s 422 me :No MOTD", ":s 251 me :y", ":s 255 me :z", ":s 353 me = #c :c b @a", ":s 366 me #c :End of /NAMES", ":s 352 me #c u h2 s a H :0 A", ":s 352 me #c u h3 s b H :0 B"]);
    expect(texts(a)).toEqual(texts(b));
  });

  it("keeps real differences and applies allowlist rules to both sides", () => {
    const a = transcript("s", [":s 221 me +i", ":s 324 me #c +nt"]);
    const b = transcript("s", [":s 324 me #c +n"]);
    expect(texts(a)).not.toEqual(texts(b));
    const rules: Rule[] = [{ command: "221", action: "drop", params: [], reason: "test: drop umode reply" }, { command: "324", action: "mask", params: [2], reason: "test: mask channel modes" }];
    expect(texts(a, rules)).toEqual(texts(b, rules));
  });
});

describe("compareClient", () => {
  it("fingerprints the first differing line", () => {
    const steps = [{ kind: "connect", client: "a", nick: "me", caps: [] }, { kind: "send", client: "a", line: "JOIN #c" }] as const;
    const expected = normaliseTranscript(transcript("s", [":s 001 me :w", ":s 221 me +i", ":s 366 me #c :End", ":me!u@h JOIN #c", ":s 353 me = #c :@me", ":s 366 me #c :End"]), []);
    const got = normaliseTranscript(transcript("s", [":s 001 me :w", ":s 221 me +i", ":s 366 me #c :End", ":me!u@h JOIN #c", ":s 353 me * #c :@me"]), []);
    const record = compareClient({ scenario: "t", steps, client: "a", expected, got });
    expect(record).toMatchObject({ step: 1, index: 4, expectedCommand: "353", gotCommand: "353", param: 1, lengthDiff: -1 });
    expect(record?.fingerprint).toBe("after JOIN: expected 353, got 353 param 1");
    expect(compareClient({ scenario: "t", steps, client: "a", expected, got: expected })).toBeNull();
  });
});

describe("generateScenario", () => {
  it("is deterministic per seed and stays within 2-4 clients", () => {
    const name = (base: string): string => `${base}x`;
    expect(generateScenario(42, name)).toEqual(generateScenario(42, name));
    expect(generateScenario(42, name)).not.toEqual(generateScenario(43, name));

    for (let seed = 0; seed < 50; seed += 1) {
      const connects = generateScenario(seed, name).steps.filter((step) => step.kind === "connect").length;
      expect(connects).toBeGreaterThanOrEqual(2);
      expect(connects).toBeLessThanOrEqual(4);
    }
  });
});
