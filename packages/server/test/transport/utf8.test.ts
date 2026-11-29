import { describe, expect, it } from "vitest";

import { decodeLine, Framer } from "../../src/transport/lines.ts";
import { BINARY, WsTransport } from "../../src/transport/ws.ts";
import { settle, TestNetwork } from "../support/network.ts";

const encoder = new TextEncoder();

// "PRIVMSG #a :" followed by the given bytes.
function privmsg(...tail: readonly number[]): Uint8Array {
  return new Uint8Array([...encoder.encode("PRIVMSG #a :"), ...tail]);
}

class FakeSocket extends EventTarget<WebSocketEventMap> {
  binaryType: "blob" | "arraybuffer" = "blob";
  readonly bufferedAmount = 0;

  accept(): void {}

  send(): void {}

  close(): void {}
}

describe("decodeLine", () => {
  it("passes valid UTF-8 through, a literal U+FFFD included", () => {
    expect(decodeLine(privmsg(0xef, 0xbf, 0xbd))).toBe("PRIVMSG #a :\uFFFD");
    expect(decodeLine(encoder.encode("PRIVMSG #a :héllo 👋"))).toBe("PRIVMSG #a :héllo 👋");
    expect(decodeLine(privmsg(0xef, 0xbf, 0xbd)).isWellFormed()).toBe(true);
  });

  it("marks invalid UTF-8 so the line is not well-formed", () => {
    // A stray byte, a truncated sequence, an overlong slash, an encoded surrogate.
    for (const bad of [[0xff], [0xe2, 0x82], [0xc0, 0xaf], [0xed, 0xa0, 0x80]]) {
      const line = decodeLine(privmsg(...bad));

      expect(line.startsWith("PRIVMSG #a :")).toBe(true);
      expect(line.isWellFormed()).toBe(false);
    }
  });

  it("marks only the invalid line of a TCP chunk", () => {
    const lines = new Framer().push(new Uint8Array([...privmsg(0xff), 10, ...privmsg(0xef, 0xbf, 0xbd), 13, 10]));

    expect(lines?.map((line) => line.isWellFormed())).toEqual([false, true]);
  });
});

describe("binary.ircv3.net frames", () => {
  it("decode strictly, per line", async () => {
    const socket = new FakeSocket();
    const transport = new WsTransport(socket, { ip: "192.0.2.1", port: 0 }, BINARY, true);
    const frame = new Uint8Array([...privmsg(0xef, 0xbf, 0xbd), 10, ...privmsg(0xc3)]);

    socket.dispatchEvent(new MessageEvent("message", { data: frame.buffer }));
    transport.close();

    const lines: string[] = [];

    for await (const line of transport.lines()) lines.push(line);

    expect(lines[0]).toBe("PRIVMSG #a :\uFFFD");
    expect(lines.map((line) => line.isWellFormed())).toEqual([true, false]);
  });
});

describe("INVALID_UTF8", () => {
  it("refuses a line with invalid bytes", async () => {
    const client = new TestNetwork().connect();

    client.transport.input(decodeLine(new Uint8Array([...encoder.encode("USER u * * :i"), 0xff, ...encoder.encode("rc")])));
    await settle();
    expect(client.transport.take()).toEqual([":irc.test FAIL USER INVALID_UTF8 :Message rejected for containing invalid UTF-8"]);
  });

  it("accepts a literal U+FFFD", async () => {
    const client = new TestNetwork().connect();

    client.transport.input("NICK u", decodeLine(encoder.encode("USER u * * :i\uFFFDrc")));
    await settle();
    expect(client.transport.take()[0]).toBe(":irc.test 001 u :Welcome to the testnet IRC Network u!~u@cloaked.test");
  });
});
