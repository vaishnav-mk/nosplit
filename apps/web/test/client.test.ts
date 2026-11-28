import { describe, expect, it } from "vitest";
import { IrcClient } from "../src/irc/client.ts";
import type { Socket } from "../src/irc/connection.ts";
import { findWindow } from "../src/irc/state.ts";

class FakeSocket implements Socket {
  sent: readonly string[] = [];
  binaryType: BinaryType = "blob";
  readyState = 1;
  onopen: Socket["onopen"] = null;
  onmessage: Socket["onmessage"] = null;
  onclose: Socket["onclose"] = null;
  send(data: string): void {
    this.sent = [...this.sent, data];
  }
  close(): void {
    this.readyState = 3;
  }
  receive(...lines: string[]): void {
    for (const data of lines) this.onmessage?.(new MessageEvent("message", { data }));
  }
}

function connect() {
  const socket = new FakeSocket();
  const client = new IrcClient({ url: "ws://test/irc", nick: "me", realname: "Me" }, () => socket);
  client.start();
  socket.onopen?.(new Event("open"));

  return { client, socket };
}

describe("IrcClient", () => {
  it("negotiates caps, registers and answers PING", () => {
    const { client, socket } = connect();
    socket.receive(":srv CAP * LS :echo-message server-time", ":srv CAP * ACK :echo-message server-time", ":srv 433 * me :in use", ":srv 001 me_ :hi", "PING :tok");
    expect(socket.sent).toEqual(["CAP LS 302", "NICK me", "USER web 0 * Me", "CAP REQ :server-time echo-message", "CAP END", "NICK me_", "PONG tok"]);
    expect(client.store.get().status).toBe("connected");
    expect(client.store.get().nick).toBe("me_");
  });

  it("echoes locally only without echo-message", () => {
    const { client, socket } = connect();
    socket.receive(":srv 001 me :hi", ":me!u@h JOIN #c");
    client.submit("hello\n/me waves");
    expect(socket.sent.slice(-2)).toEqual(["PRIVMSG #c hello", "PRIVMSG #c :\x01ACTION waves\x01"]);
    expect(findWindow(client.store.get(), "#c")?.lines.slice(-2).map((l) => l.kind)).toEqual(["message", "action"]);
  });
});
