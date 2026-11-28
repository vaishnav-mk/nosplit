export interface Source {
  readonly nick: string;
  readonly user: string;
  readonly host: string;
}

// Partial forms ("nick", "nick!user", "nick@host") fill missing parts with "" (ircdocs userhost-split).
// A bare name with a '.' is a server name, so it gives null.
export function parseSource(value: string): Source | null {
  if (value === "") return null;

  const at = value.indexOf("@");
  const userhost = at === -1 ? value : value.slice(0, at);
  const bang = userhost.indexOf("!");

  if (bang === -1 && at === -1 && value.includes(".")) return null;

  return {
    nick: bang === -1 ? userhost : userhost.slice(0, bang),
    user: bang === -1 ? "" : userhost.slice(bang + 1),
    host: at === -1 ? "" : value.slice(at + 1),
  };
}

export function formatSource(source: Source): string {
  const user = source.user === "" ? "" : `!${source.user}`;
  const host = source.host === "" ? "" : `@${source.host}`;

  return `${source.nick}${user}${host}`;
}
