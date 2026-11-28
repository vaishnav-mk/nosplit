// A TLS record header (handshake, version 3.x) followed by a ClientHello message.
// IRC starts with printable ASCII, so the first byte alone is decisive in practice.
export function looksLikeTls(bytes: Uint8Array): boolean {
  if (bytes.length < 3 || bytes[0] !== 0x16 || bytes[1] !== 0x03 || (bytes[2] ?? 0xff) > 0x04) {
    return false;
  }

  return bytes.length < 6 || bytes[5] === 0x01;
}
