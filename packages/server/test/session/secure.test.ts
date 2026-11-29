import { describe, expect, it } from "vitest";

import { register, settle, TestNetwork } from "../support/network.ts";

describe("WHOIS 671", () => {
  it("follows the transport's secure flag, not its kind", async () => {
    const client = new TestNetwork().connect();

    await register(client, "alice");
    client.transport.input("WHOIS alice");
    await settle();
    expect(client.transport.take().some((line) => line.includes(" 671 "))).toBe(false);
  });
});
