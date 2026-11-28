import { useState, type FormEvent } from "react";
import { isValidNick } from "@nosplit/protocol";
import { decodeText, defaultServerUrl, usePref } from "./prefs.ts";
import type { ConnectRequest } from "./types.ts";

/** Nick and server fields for both connect screens, remembered between visits. */
export function useConnectForm(onConnect: (request: ConnectRequest) => void) {
  const [nick, setNick] = usePref("nick", decodeText);
  const [server, setServer] = usePref("server", decodeText);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const url = server.trim() || defaultServerUrl();

    if (!isValidNick(nick.trim(), 30)) setError("Nicknames start with a letter and use letters, digits and - _ [ ] \\ ` ^ { } |, up to 30 characters.");
    else if (!/^wss?:\/\/\S+$/.test(url)) setError("The server address starts with ws:// or wss://.");
    else onConnect({ nick: nick.trim(), url });
  };

  return { nick, setNick, server, setServer, error, submit, placeholder: defaultServerUrl() };
}
