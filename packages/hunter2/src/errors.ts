const engineErrors = new Map([
  [3, "unsupported protocol version"],
  [4, "bad record version"],
  [5, "bad record length"],
  [6, "record too large"],
  [7, "bad record MAC"],
  [9, "unknown record type"],
  [10, "unexpected message"],
  [14, "bad handshake message"],
  [16, "bad cipher suite"],
  [19, "bad secure renegotiation"],
  [21, "bad SNI"],
  [24, "bad Finished message"],
  [27, "bad signature"],
]);

const alerts = new Map([
  [0, "close_notify"],
  [10, "unexpected_message"],
  [20, "bad_record_mac"],
  [40, "handshake_failure"],
  [47, "illegal_parameter"],
  [50, "decode_error"],
  [70, "protocol_version"],
  [71, "insufficient_security"],
  [80, "internal_error"],
]);

// `code` is BearSSL's br_ssl_engine_last_error(): 256+n for a received fatal alert, 512+n for a sent one.
export class TlsError extends Error {
  readonly code: number;

  constructor(code: number, message?: string) {
    const alert = code >= 512 ? code - 512 : code - 256;
    const describe = `${alerts.get(alert) ?? "alert"} (${alert})`;
    const text = code >= 512 ? `sent fatal alert ${describe}` : code >= 256 ? `received fatal alert ${describe}` : (engineErrors.get(code) ?? `error ${code}`);
    super(`hunter2: ${message ?? text}`);
    this.name = "TlsError";
    this.code = code;
  }
}
