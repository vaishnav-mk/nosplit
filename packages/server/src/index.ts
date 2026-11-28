// Placeholder until the real server lands: greets, answers PING, honours QUIT.
const SERVER = "nosplit";

// RFC 1459 caps a line at 512 bytes; anything far past that without a newline is not IRC.
const MAX_BUFFER = 8_192;

const encoder = new TextEncoder();

export default {
  async connect(socket: Socket): Promise<void> {
    const writer = socket.writable.getWriter();
    const send = (line: string) => writer.write(encoder.encode(`${line}\r\n`));
    const reader = socket.readable.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";

    await send(`:${SERVER} NOTICE * :*** nosplit is being built, check back soon`);

    for (;;) {
      const { value, done } = await reader.read();

      if (done) return;

      buffer += value;

      if (buffer.length > MAX_BUFFER) return socket.close();

      const lines = buffer.split(/\r?\n/);

      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const [command = "", ...params] = line.split(" ");

        if (command.toUpperCase() === "PING") await send(`:${SERVER} PONG ${SERVER} ${params.join(" ")}`);

        if (command.toUpperCase() === "QUIT") return socket.close();
      }
    }
  },

  fetch(): Response {
    return new Response("nosplit: IRC on Durable Objects, under construction\n");
  },
} satisfies ExportedHandler;
