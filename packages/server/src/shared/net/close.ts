// WebSocket close codes we send or handle (https://www.rfc-editor.org/rfc/rfc6455#section-7.4.1).
export const CloseCode = { Normal: 1000, NoStatus: 1005, Abnormal: 1006, InternalError: 1011, ServiceRestart: 1012 } as const;

export type CloseCode = (typeof CloseCode)[keyof typeof CloseCode];

// Completes the close handshake from our side; the peer may already be gone.
export function closeQuietly(ws: Pick<WebSocket, "close">, code: number, reason = ""): void {
  // 1005 and 1006 are reserved: they can be received but never sent.
  const sendable = code === CloseCode.NoStatus || code === CloseCode.Abnormal ? CloseCode.Normal : code;

  try {
    ws.close(sendable, reason);
  } catch {
    // Already closed.
  }
}
