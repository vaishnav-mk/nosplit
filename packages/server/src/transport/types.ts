export const TransportKind = { Tcp: "tcp", Ws: "ws" } as const;

export type TransportKind = (typeof TransportKind)[keyof typeof TransportKind];

export interface Peer {
  readonly ip: string;
  readonly port: number;
}

export interface Transport {
  readonly kind: TransportKind;
  readonly peer: Peer;
  // TLS on the TCP port, or wss (WHOIS 671).
  readonly secure: boolean;
  // A line that wasn't valid UTF-8 comes through with lone surrogates in place of the bad bytes (isWellFormed() is false).
  // Once the transport is closing, it ends only after the close is done, so the caller can't drop the socket early.
  lines(): AsyncIterable<string>;
  send(line: string): void;
  close(reason?: string): void;
  readonly closed: Promise<void>;
  // Set when the transport closed itself (SendQ, ReadQ) or the peer went away, so the session can quit with it.
  readonly closeReason: string | null;
}
