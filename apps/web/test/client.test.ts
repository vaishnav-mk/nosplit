import { describe, expect, it } from "vitest";
import { IrcClient } from "../src/irc/client/client.ts";
import type { Socket } from "../src/irc/client/connection.ts";
import type { SaslCredentials } from "../src/irc/negotiation/sasl.ts";
import { findWindow } from "../src/irc/state/state.ts";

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

function connect(sasl: SaslCredentials | null = null) {
  const socket = new FakeSocket();
  const client = new IrcClient({ url: "ws://test/irc", nick: "me", realname: "Me", sasl }, () => socket);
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

  it("logs in with SASL PLAIN before CAP END", () => {
    const { socket } = connect({ account: "acct", password: "pw" });
    socket.receive(":srv CAP * LS :sasl=PLAIN,EXTERNAL", ":srv CAP * ACK :sasl", "AUTHENTICATE +", ":srv 900 me me!u@h acct :You are now logged in as acct", ":srv 903 me :SASL authentication successful");
    expect(socket.sent.slice(3)).toEqual(["CAP REQ :sasl", "AUTHENTICATE PLAIN", `AUTHENTICATE ${btoa("acct\0acct\0pw")}`, "CAP END"]);
  });

  it("plays chathistory into the joined channel without unread, deduped by msgid", () => {
    const { client, socket } = connect();
    socket.receive(":srv CAP * LS :batch draft/chathistory server-time", ":srv CAP * ACK :batch draft/chathistory server-time", ":srv 001 me :hi", "@time=2026-01-01T00:00:05.000Z :me!u@h JOIN #c");
    expect(socket.sent.slice(-2)).toEqual(["MODE #c", "CHATHISTORY LATEST #c * 50"]);
    expect(findWindow(client.store.get(), "#c")?.history).toBe("loading");
    socket.receive(
      "@time=2026-01-01T00:00:06.000Z;msgid=b :bob!b@h PRIVMSG #c :live",
      ":srv BATCH +h chathistory #c",
      "@batch=h;time=2026-01-01T00:00:01.000Z;msgid=a :alice!a@h PRIVMSG #c :old me",
      "@batch=h;time=2026-01-01T00:00:06.000Z;msgid=b :bob!b@h PRIVMSG #c :live",
      ":srv BATCH -h",
    );
    const w = findWindow(client.store.get(), "#c");
    expect(w?.lines.map((l) => ("text" in l ? l.text : l.kind))).toEqual(["old me", "join", "live"]);
    expect([w?.history, w?.unread]).toEqual(["done", 0]);
  });

  it("routes labeled replies to the window that asked and hides errors for its own requests", () => {
    const { client, socket } = connect();
    socket.receive(":srv CAP * LS :batch labeled-response", ":srv CAP * ACK :batch labeled-response", ":srv 001 me :hi", ":me!u@h JOIN #c");
    expect(socket.sent.at(-1)).toBe("@label=n1 MODE #c");
    socket.receive("@label=n1 :srv 421 me MODE :Unknown command");
    client.submit("/whois bob");
    client.activate("*");
    socket.receive("@label=n2 :srv BATCH +w labeled-response", "@batch=w :srv 311 me bob b h * :Bob", ":srv BATCH -w", "@label=n3 :srv ACK");
    const state = client.store.get();
    expect(findWindow(state, "#c")?.lines.map((l) => ("text" in l ? l.text : l.kind))).toEqual(["join", "bob [b@h]", " ircname  : Bob"]);
    expect(state.active).toBe("*");
  });
});
