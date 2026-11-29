import { acceptTls, looksLikeTls, type TlsStream } from "@nosplit/hunter2";
import { within } from "../shared/net/within.ts";

const HANDSHAKE_TIMEOUT_MS = 10_000;

// A client that stopped reading holds close_notify (and the writer's close) forever; the socket closes anyway.
const CLOSE_NOTIFY_TIMEOUT_MS = 1000;

// A client that connects and says nothing never reaches the session's keepalive, so the sniff needs its own limit.
const FIRST_BYTES_TIMEOUT_MS = 60_000;

// A raw connection: a Workers Socket fits.
export interface RawSocket extends TlsStream {
  close(): Promise<void>;
}

// What TcpTransport reads and writes: plaintext either way, and whether TLS carried it.
export interface ByteSocket extends RawSocket {
  readonly secure: boolean;
}

// PEM certificate chain (leaf first) and key, from the TLS_CERT_CHAIN and TLS_KEY secrets.
export interface TlsConfig {
  readonly module: WebAssembly.Module;
  readonly certificateChain: string;
  readonly privateKey: string;
}

// Peeks the first chunk: a ClientHello goes through hunter2 when TLS is configured, anything else is plain IRC.
// Returns null when the client left or stayed silent, the handshake failed, or it spoke TLS to a plain-only server.
export async function sniff(socket: RawSocket, tls: TlsConfig | null): Promise<ByteSocket | null> {
  const reader = socket.readable.getReader();

  const first = await within(
    reader.read().catch(() => null),
    FIRST_BYTES_TIMEOUT_MS,
    null,
  );

  const hangUp = async (): Promise<null> => {
    await socket.close().catch(() => undefined);

    return null;
  };

  // On a timeout the read is still pending, so the lock stays and the socket just closes.
  if (first === null || first.done) return hangUp();

  reader.releaseLock();

  const initialBytes: Uint8Array = first.value;

  if (!looksLikeTls(initialBytes)) {
    let pending: Uint8Array | undefined = initialBytes;
    const rest = socket.readable.getReader();

    // The peeked bytes go back in front of the rest of the stream.
    const readable = new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        if (pending !== undefined) {
          controller.enqueue(pending);
          pending = undefined;

          return;
        }

        const { done, value } = await rest.read();

        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: rest.cancel.bind(rest),
    });

    return { readable, writable: socket.writable, close: socket.close.bind(socket), secure: false };
  }

  if (tls === null) return hangUp();

  const connection = acceptTls(socket, { ...tls, initialBytes });

  const handshook = await within(
    connection.handshake.then(
      () => true,
      () => false,
    ),
    HANDSHAKE_TIMEOUT_MS,
    false,
  );

  // The alert or close_notify first, then the TCP close, which happens even if that never flushes.
  const close = async (): Promise<void> => {
    await within(connection.close().catch(() => undefined), CLOSE_NOTIFY_TIMEOUT_MS, undefined);
    await socket.close().catch(() => undefined);
  };

  if (!handshook) {
    await close();

    return null;
  }

  return { readable: connection.readable, writable: connection.writable, close, secure: true };
}
