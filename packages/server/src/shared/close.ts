// Completes the close handshake from our side; the peer may already be gone.
export function closeQuietly(ws: Pick<WebSocket, "close">, code: number, reason = ""): void {
  // 1005 and 1006 are reserved: they can be received but never sent.
  const sendable = code === 1005 || code === 1006 ? 1000 : code;

  try {
    ws.close(sendable, reason);
  } catch {
    // Already closed.
  }
}
