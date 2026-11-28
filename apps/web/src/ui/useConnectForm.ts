import { useState, type FormEvent } from "react";
import { isValidNick } from "@nosplit/protocol";
import { decodeText, defaultServerUrl, usePref } from "./prefs.ts";
import type { ConnectRequest } from "./types.ts";
import { useSaslOffer } from "./useSaslOffer.ts";

/** Nick, server and (when the server offers SASL) account fields for both connect screens. The password is never stored. */
export function useConnectForm(onConnect: (request: ConnectRequest) => void) {
  const [nick, setNick] = usePref("nick", decodeText);
  const [server, setServer] = usePref("server", decodeText);
  const [account, setAccount] = usePref("account", decodeText);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const url = server.trim() || defaultServerUrl();
  const sasl = useSaslOffer(url);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const login = sasl && account.trim() !== "" && password !== "" ? { account: account.trim(), password } : null;

    if (!isValidNick(nick.trim(), 30)) setError("Nicknames start with a letter and use letters, digits and - _ [ ] \\ ` ^ { } |, up to 30 characters.");
    else if (!/^wss?:\/\/\S+$/.test(url)) setError("The server address starts with ws:// or wss://.");
    else if (sasl && (account.trim() === "") !== (password === "")) setError("To log in, enter both your account and password. Leave both empty to connect without an account.");
    else onConnect({ nick: nick.trim(), url, sasl: login });
  };

  return { nick, setNick, server, setServer, account, setAccount, password, setPassword, sasl, error, submit, placeholder: defaultServerUrl() };
}
