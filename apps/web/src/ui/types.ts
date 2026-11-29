import type { IrcClient } from "../irc/client/client.ts";
import type { SaslCredentials } from "../irc/negotiation/sasl.ts";
import type { ClientState } from "../irc/state/types.ts";
import type { Skin, Theme } from "./prefs.ts";

export interface Appearance {
  readonly skin: Skin;
  readonly toggleSkin: () => void;
  readonly theme: Theme;
  readonly setTheme: (theme: Theme) => void;
}

export interface ChatProps {
  readonly client: IrcClient;
  readonly state: ClientState;
  readonly appearance: Appearance;
}

export interface ConnectRequest {
  readonly nick: string;
  readonly url: string;
  readonly sasl: SaslCredentials | null;
}

export interface ConnectProps {
  readonly appearance: Appearance;
  readonly onConnect: (request: ConnectRequest) => void;
}
