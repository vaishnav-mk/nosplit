// Network-wide rules, advertised in ISUPPORT and enforced by sessions and channels alike.
export const CASEMAPPING = "ascii";
export const CHANTYPES = "#";
export const NICKLEN = 30;
export const CHANNELLEN = 64;
export const TOPICLEN = 390;
export const USERLEN = 16;
export const REALNAMELEN = 128;

// Membership modes, highest first, and the prefix each shows as.
export const PREFIX_MODES = "ov";
export const PREFIX_CHARS = "@+";

export function prefixOf(mode: string): string {
  return PREFIX_CHARS[PREFIX_MODES.indexOf(mode)] ?? "";
}

// Channel modes a new channel starts with.
export const DEFAULT_CHANNEL_MODES = "nt";

export function isupportTokens(network: string): readonly string[] {
  return [
    "AWAYLEN=390",
    `CASEMAPPING=${CASEMAPPING}`,
    "CHANLIMIT=#:100",
    "CHANMODES=b,k,l,imnst",
    `CHANNELLEN=${CHANNELLEN}`,
    `CHANTYPES=${CHANTYPES}`,
    "KICKLEN=390",
    "MODES=4",
    `NETWORK=${network}`,
    `NICKLEN=${NICKLEN}`,
    `PREFIX=(${PREFIX_MODES})${PREFIX_CHARS}`,
    `TOPICLEN=${TOPICLEN}`,
    `USERLEN=${USERLEN}`,
  ];
}
