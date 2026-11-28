export interface SaslCredentials {
  readonly account: string;
  readonly password: string;
}

/** AUTHENTICATE lines for SASL PLAIN: base64 in 400-byte chunks, and "+" after an exact multiple of 400. */
export function plainPayload({ account, password }: SaslCredentials): string[] {
  const bytes = new TextEncoder().encode(`${account}\0${account}\0${password}`);
  const encoded = btoa(String.fromCharCode(...bytes));
  const chunks = [...(encoded.match(/.{1,400}/g) ?? [])];

  if (encoded.length % 400 === 0) chunks.push("+");

  return chunks.map((chunk) => `AUTHENTICATE ${chunk}`);
}
