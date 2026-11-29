import { readFileSync } from "node:fs";
import { duplexPair, type Duplex } from "node:stream";

import type { RawSocket, TlsConfig } from "../../src/transport/tls.ts";

const fixtures = new URL("../../../hunter2/", import.meta.url);
const wasm = new WebAssembly.Module(readFileSync(new URL("wasm/hunter2.wasm", fixtures)));

export const CERT = readFileSync(new URL("test/fixtures/test-only-p256.cert.pem", fixtures), "utf8");
export const TLS: TlsConfig = { module: wasm, certificateChain: CERT, privateKey: readFileSync(new URL("test/fixtures/test-only-p256.key.pem", fixtures), "utf8") };

export interface RawPair {
  // The server's end, shaped like a Workers Socket.
  readonly server: RawSocket;
  readonly client: Duplex;
  // Every chunk the server got onto the wire, in order.
  readonly wire: Uint8Array[];
  // What the Workers runtime does to a connect() socket once the handler returns: drop it, queued bytes or not.
  kill(): Promise<void>;
  // A peer that stopped reading with the TCP window full: later writes never complete.
  stall(): void;
}

// hunter2's helper uses Duplex.toWeb, whose stream types don't line up with lib.dom's here.
export function rawPair(): RawPair {
  const [client, end] = duplexPair();
  const wire: Uint8Array[] = [];

  let open = true;
  let stalled = false;

  end.on("error", () => undefined);

  const readable = new ReadableStream<Uint8Array>({
    start: (controller) => {
      end.on("data", (chunk: Buffer) => open && controller.enqueue(new Uint8Array(chunk)));
      end.on("end", () => open && controller.close());
      end.on("close", () => {
        open = false;
      });
    },
    cancel: () => {
      open = false;
      end.destroy();
    },
  });

  // Like a Workers socket write, this settles a little after the bytes are handed over, never in the same tick.
  const writable = new WritableStream<Uint8Array>({
    write: (chunk) =>
      new Promise((resolve, reject) => {
        if (stalled) return;

        end.write(chunk, (error) => {
          if (error === null || error === undefined) wire.push(chunk);

          setTimeout(() => (error === null || error === undefined ? resolve() : reject(error)), 1);
        });
      }),
    close: () => void end.end(),
  });

  // A FIN, as openssl saw in production; anything written after it fails.
  const kill = async (): Promise<void> => void end.end();

  const stall = (): void => {
    stalled = true;
  };

  return { server: { readable, writable, close: kill }, client, wire, kill, stall };
}

// TLS 1.2 record content types, in the order the server sent them.
export function recordTypes(wire: readonly Uint8Array[]): number[] {
  const bytes = Buffer.concat(wire);
  const types: number[] = [];

  for (let offset = 0; offset + 5 <= bytes.length; offset += 5 + bytes.readUInt16BE(offset + 3)) types.push(bytes[offset] ?? 0);

  return types;
}
