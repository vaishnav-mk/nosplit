import { describe, expect, it } from "vitest";
import { parse } from "@nosplit/protocol";
import { capStep, initialCaps } from "../src/irc/negotiation/caps.ts";

function run(lines: readonly string[]) {
  let state = initialCaps;
  const sent: string[] = [];

  for (const line of lines) {
    const msg = parse(line);

    if (!msg) throw new Error(`bad line ${line}`);
    const step = capStep(state, msg);
    state = step.state;
    sent.push(...step.send);
  }

  return { state, sent };
}

describe("capStep", () => {
  it("collects a multi-line LS and requests only wanted caps", () => {
    const { sent } = run([":srv CAP * LS * :away-notify batch sasl=PLAIN", ":srv CAP * LS :echo-message server-time draft/x"]);
    expect(sent).toEqual(["CAP REQ :server-time echo-message away-notify batch"]);
  });

  it("ends negotiation on ACK and records enabled caps", () => {
    const { state, sent } = run([":srv CAP * LS :server-time", ":srv CAP nick ACK :server-time"]);
    expect(sent).toEqual(["CAP REQ :server-time", "CAP END"]);
    expect([...state.enabled]).toEqual(["server-time"]);
  });

  it("ends right away when nothing is wanted, and on NAK", () => {
    expect(run([":srv CAP * LS :sasl"]).sent).toEqual(["CAP END"]);
    expect(run([":srv CAP * LS :batch", ":srv CAP * NAK :batch"]).sent).toEqual(["CAP REQ :batch", "CAP END"]);
  });

  it("follows cap-notify NEW and DEL after registration", () => {
    const { state, sent } = run([
      ":srv CAP * LS :cap-notify",
      ":srv CAP n ACK :cap-notify",
      ":srv CAP n NEW :away-notify",
      ":srv CAP n ACK :away-notify",
      ":srv CAP n DEL :away-notify",
    ]);

    expect(sent).toEqual(["CAP REQ :cap-notify", "CAP END", "CAP REQ :away-notify"]);
    expect([...state.enabled]).toEqual(["cap-notify"]);
  });
});

describe("sasl", () => {
  it("requests sasl only with credentials and PLAIN offered, holding CAP END", () => {
    const withCreds = (lines: readonly string[]) => {
      let state = { ...initialCaps, sasl: true };
      const sent: string[] = [];

      for (const line of lines) {
        const msg = parse(line);

        if (!msg) throw new Error(`bad line ${line}`);
        const step = capStep(state, msg);
        state = step.state;
        sent.push(...step.send);
      }

      return sent;
    };

    expect(withCreds([":srv CAP * LS :sasl=EXTERNAL"])).toEqual(["CAP END"]);
    expect(withCreds([":srv CAP * LS :sasl server-time", ":srv CAP * ACK :sasl server-time"])).toEqual(["CAP REQ :server-time sasl", "AUTHENTICATE PLAIN"]);
  });
});
