export interface Ctcp {
  readonly command: string;
  readonly text: string;
}

const DELIM = "\x01";

// The closing \x01 is optional on receipt (modern.ircdocs.horse CTCP).
export function parseCtcp(text: string): Ctcp | null {
  if (!text.startsWith(DELIM)) return null;

  const body = text.slice(1, text.endsWith(DELIM) && text.length > 1 ? -1 : undefined);
  const space = body.indexOf(" ");
  const command = space === -1 ? body : body.slice(0, space);

  if (command === "") return null;

  return { command, text: space === -1 ? "" : body.slice(space + 1) };
}

export function formatCtcp(ctcp: Ctcp): string {
  return `${DELIM}${ctcp.command}${ctcp.text === "" ? "" : ` ${ctcp.text}`}${DELIM}`;
}
