import * as v from "valibot";

import colos from "./colos.json";

export const Region = { Wnam: "wnam", Enam: "enam", Sam: "sam", Weur: "weur", Eeur: "eeur", Apac: "apac", Oc: "oc", Afr: "afr", Me: "me" } as const;

export type Region = (typeof Region)[keyof typeof Region];

export const REGIONS: readonly Region[] = Object.values(Region);

const BY_NAME = new Map<string, Region>(REGIONS.map((region) => [region, region]));
const FALLBACK: Region = Region.Enam;

// colos.json is [city, lat, lon, hint]; apac-ne and apac-se are placement detail inside apac.
const REGION_OF = new Map<string, Region>();

for (const [colo, entry] of Object.entries(colos)) {
  const region = BY_NAME.get(String(entry[3]).replace(/^apac-.*$/, Region.Apac));

  if (region !== undefined) REGION_OF.set(colo, region);
}

const RegionSchema = v.enum(Region);

// A region name from an untrusted header, or null.
export function parseRegion(value: string | null): Region | null {
  return v.is(RegionSchema, value) ? value : null;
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
