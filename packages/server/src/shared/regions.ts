import colos from "./colos.json";

export const REGIONS = ["wnam", "enam", "sam", "weur", "eeur", "apac", "oc", "afr", "me"] as const;

export type Region = (typeof REGIONS)[number];

const BY_NAME = new Map<string, Region>(REGIONS.map((region) => [region, region]));
const FALLBACK: Region = "enam";

// colos.json is [city, lat, lon, hint]; apac-ne and apac-se are placement detail inside apac.
const REGION_OF = new Map<string, Region>();

for (const [colo, entry] of Object.entries(colos)) {
  const region = BY_NAME.get(String(entry[3]).replace(/^apac-.*$/, "apac"));

  if (region !== undefined) REGION_OF.set(colo, region);
}

// A region name from an untrusted header, or null.
export function parseRegion(value: string | null): Region | null {
  return BY_NAME.get(value ?? "") ?? null;
}

export function regionOf(colo: string | null): Region {
  return REGION_OF.get(colo ?? "") ?? FALLBACK;
}

let colo: Promise<string | null> | null = null;

// TCP sockets have no request.cf, so ask the edge once per isolate which colo runs us.
export function isolateColo(): Promise<string | null> {
  colo ??= fetch("https://cloudflare.com/cdn-cgi/trace")
    .then((response) => response.text())
    .then((text) => /^colo=(\w+)$/m.exec(text)?.[1] ?? null)
    .catch(() => null);

  return colo;
}
