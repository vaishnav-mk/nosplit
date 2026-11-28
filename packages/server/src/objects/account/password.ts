// Password hashes: "pbkdf2-sha256:<iterations>:<salt base64>:<hash base64>". Accounts and NOSPLIT_OPERS share it.
// No "$": wrangler expands it in --secrets-file values, and so do shells.
// workerd refuses PBKDF2 above 100,000 iterations, so that is both the floor and the ceiling.
export const ITERATIONS = 100_000;

const SCHEME = "pbkdf2-sha256";
const SALT_BYTES = 16;
const HASH_BITS = 256;
const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

// Null for anything that isn't valid base64.
export function fromBase64(text: string): Uint8Array | null {
  try {
    return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, HASH_BITS);

  return new Uint8Array(bits);
}

// Compares every byte whatever the first difference, so timing says nothing about how much matched.
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  let difference = a.length ^ b.length;

  for (let index = 0; index < a.length; index += 1) difference |= (a[index] ?? 0) ^ (b[index % b.length] ?? 0);

  return difference === 0;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derive(password, salt, ITERATIONS);

  return [SCHEME, String(ITERATIONS), toBase64(salt), toBase64(hash)].join(":");
}

// False for a wrong password and for a malformed hash alike. A null hash still costs one derivation,
// so a missing account or operator answers in the same time as a wrong password.
export async function checkPassword(password: string, encoded: string | null): Promise<boolean> {
  const [scheme, rounds, saltText, hashText] = (encoded ?? "").split(":");
  const iterations = Number(rounds);
  const salt = fromBase64(saltText ?? "");
  const expected = fromBase64(hashText ?? "");
  const valid = scheme === SCHEME && Number.isSafeInteger(iterations) && iterations > 0 && iterations <= ITERATIONS && salt !== null && expected !== null;
  const actual = await derive(password, new Uint8Array(valid ? salt : new Uint8Array(SALT_BYTES)), valid ? iterations : ITERATIONS);

  return valid && expected.length > 0 && sameBytes(actual, expected);
}
