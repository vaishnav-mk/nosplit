// Stateless IRC stand-in: registers, acks joins, echoes channel messages to the sender only.
// Lets excessflood measure its own limits without loading a real server.
export default {
  fetch(request: Request): Response {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("mock irc\n");
    const [client, server] = Object.values(new WebSocketPair());

    if (client === undefined || server === undefined) return new Response("no pair", { status: 500 });
    server.accept();
    let nick = "*";

    server.addEventListener("message", (event) => {
      const line = event.data instanceof ArrayBuffer ? new TextDecoder().decode(event.data) : event.data;
      const [command = "", arg = "", ...rest] = line.split(" ");
      const me = `${nick}!u@mock`;

      if (command === "CAP" && arg === "LS") server.send(":mock CAP * LS :echo-message draft/no-implicit-names");

      if (command === "CAP" && arg === "REQ") server.send(`:mock CAP * ACK ${rest.join(" ")}`);

      if (command === "NICK") nick = arg;

      if (command === "CAP" && arg === "END") server.send(`:mock 001 ${nick} :Welcome`);

      if (command === "JOIN") for (const channel of arg.split(",")) server.send(`:${me} JOIN ${channel}`);

      if (command === "PRIVMSG") server.send(`:${me} ${line}`);

      if (command === "PING") server.send(`:mock PONG mock ${arg}`);

      if (command === "QUIT") server.close(1000, "quit");
    });

    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": "text.ircv3.net" } });
  },
} satisfies ExportedHandler;
