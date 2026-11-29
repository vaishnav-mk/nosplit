import { describe, expect, it } from "vitest";

import { frameLines, Framer, isTooLong, READQ_BYTES } from "../../src/transport/lines.ts";
import { parsePeer } from "../../src/transport/tcp.ts";
import { pickSubprotocol } from "../../src/transport/ws.ts";

const encoder = new TextEncoder();

describe("Framer", () => {
  it("splits on CRLF or LF across chunks and skips empty lines", () => {
    const framer = new Framer();

    expect(framer.push(encoder.encode("NICK a\r\nUSER"))).toEqual(["NICK a"]);
    expect(framer.push(encoder.encode(" a 0 * :A\n\r\nPING x\r"))).toEqual(["USER a 0 * :A"]);
    expect(framer.push(encoder.encode("\n"))).toEqual(["PING x"]);
  });

  it("keeps UTF-8 split across chunks intact", () => {
    const framer = new Framer();
    const line = encoder.encode("PRIVMSG #a :héllo\n");

    expect(framer.push(line.subarray(0, 14))).toEqual([]);
    expect(framer.push(line.subarray(14))).toEqual(["PRIVMSG #a :héllo"]);
  });

  it("gives up past the ReadQ without a line ending", () => {
    expect(new Framer().push(new Uint8Array(READQ_BYTES + 1))).toBeNull();
  });
});

describe("limits", () => {
  it("allows 510 bytes of body and 8191 of tags", () => {
    expect(isTooLong("x".repeat(510))).toBe(false);
    expect(isTooLong("x".repeat(511))).toBe(true);
    expect(isTooLong(`@${"t".repeat(8189)} ${"x".repeat(510)}`)).toBe(false);
    expect(isTooLong(`@${"t".repeat(8190)} PING`)).toBe(true);
  });

  it("splits lax WebSocket frames", () => {
    expect(frameLines("PING a\r\n")).toEqual(["PING a"]);
    expect(frameLines("PING a\nPING b")).toEqual(["PING a", "PING b"]);
  });
});

describe("peers and subprotocols", () => {
  it("parses IPv4 and IPv6 remote addresses", () => {
    expect(parsePeer("203.0.113.5:4242")).toEqual({ ip: "203.0.113.5", port: 4242 });
    expect(parsePeer("[2001:db8::1]:6667")).toEqual({ ip: "2001:db8::1", port: 6667 });
  });

  it("picks the first IRCv3 subprotocol offered", () => {
    expect(pickSubprotocol("foo, binary.ircv3.net, text.ircv3.net")).toBe("binary.ircv3.net");
    expect(pickSubprotocol("text.ircv3.net")).toBe("text.ircv3.net");
    expect(pickSubprotocol(null)).toBeNull();
  });
});
