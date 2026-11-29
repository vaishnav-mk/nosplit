interface PemBlock {
  readonly label: string;
  readonly der: Uint8Array;
}

function decodePem(text: string): PemBlock[] {
  const blocks: PemBlock[] = [];

  for (const match of text.matchAll(/-----BEGIN ([A-Z0-9 ]+)-----([^-]*)-----END \1-----/g)) {
    const binary = atob((match[2] ?? "").replace(/\s+/g, ""));
    blocks.push({ label: match[1] ?? "", der: Uint8Array.from(binary, (c) => c.charCodeAt(0)) });
  }

  return blocks;
}

const PemLabel = { Certificate: "CERTIFICATE", PrivateKey: "PRIVATE KEY", EcPrivateKey: "EC PRIVATE KEY", RsaPrivateKey: "RSA PRIVATE KEY" } as const;

const keyLabels: ReadonlySet<string> = new Set([PemLabel.PrivateKey, PemLabel.EcPrivateKey, PemLabel.RsaPrivateKey]);

export function certificatesFromPem(text: string): Uint8Array[] {
  const certs = decodePem(text).flatMap((block) => (block.label === PemLabel.Certificate ? [block.der] : []));

  if (certs.length === 0) throw new Error("hunter2: no CERTIFICATE block in certificate chain PEM");

  return certs;
}

export function privateKeyFromPem(text: string): Uint8Array {
  const block = decodePem(text).find((b) => keyLabels.has(b.label));

  if (block === undefined) {
    throw new Error("hunter2: no unencrypted PRIVATE KEY, EC PRIVATE KEY or RSA PRIVATE KEY block");
  }

  return block.der;
}
