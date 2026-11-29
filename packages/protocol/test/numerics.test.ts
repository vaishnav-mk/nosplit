import { describe, expect, it } from "vitest";
import { ERR, RPL } from "../src/index.ts";

describe("numerics", () => {
  it("has the core, SASL and MONITOR codes", () => {
    expect(RPL.WELCOME).toBe("001");
    expect(RPL.ISUPPORT).toBe("005");
    expect(RPL.BOUNCE).toBe("010");
    expect(RPL.NAMREPLY).toBe("353");
    expect(RPL.INVEXLIST).toBe("346");
    expect(RPL.SASLMECHS).toBe("908");
    expect(RPL.MONONLINE).toBe("730");
    expect(ERR.NOSUCHNICK).toBe("401");
    expect(ERR.NICKNAMEINUSE).toBe("433");
    expect(ERR.SASLFAIL).toBe("904");
    expect(ERR.MONLISTFULL).toBe("734");
    expect(ERR.INVALIDCAPCMD).toBe("410");
    expect(ERR.BANLISTFULL).toBe("478");
  });

  it("uses three digit codes, unique within each object", () => {
    for (const table of [RPL, ERR]) {
      const codes = Object.values(table);

      for (const code of codes) expect(code).toMatch(/^\d{3}$/);
      expect(new Set(codes).size).toBe(codes.length);
    }
  });
});

