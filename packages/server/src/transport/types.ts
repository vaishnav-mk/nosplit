export type TransportKind = "tcp" | "ws";

export interface Peer {
  readonly ip: string;
  readonly port: number;
}

export interface Transport {
  readonly kind: TransportKind;
  readonly peer: Peer;
  lines(): AsyncIterable<string>;
  send(line: string): void;
  close(reason?: string): void;
  readonly closed: Promise<void>;
  // Set when the transport closed itself (SendQ, ReadQ) or the peer went away, so the session can quit with it.
  readonly closeReason: string | null;
}
