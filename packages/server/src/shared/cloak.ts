const encoder = new TextEncoder();
let keys: { readonly secret: string; readonly key: Promise<CryptoKey> } | null = null;

// Hosts are HMAC(ip) so bans can match a client without anyone seeing its address.
export async function cloak(ip: string, secret: string, suffix: string): Promise<string> {
  if (keys?.secret !== secret) {
    const key = crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);

    keys = { secret, key };
  }

  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", await keys.key, encoder.encode(ip)));
  const hex = Array.from(mac.subarray(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");

  return `${hex.slice(0, 8)}.${hex.slice(8, 16)}.${suffix}`;
}
