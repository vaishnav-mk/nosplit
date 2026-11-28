// One JSON line per event, so `wrangler tail | grep <sid>` follows one session through every object.
export interface LogFields {
  readonly sid?: string;
  readonly relay?: string;
  readonly channel?: string;
  readonly nick?: string | null;
  readonly [field: string]: string | number | boolean | null | undefined;
}

export function log(event: string, fields: LogFields): void {
  console.log(JSON.stringify({ event, ...fields }));
}
