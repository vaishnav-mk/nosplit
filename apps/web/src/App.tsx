import { lazy, Suspense, useEffect, useState } from "react";
import { ClassicChat } from "./classic/ClassicChat.tsx";
import { ClassicConnect } from "./classic/ClassicConnect.tsx";
import { IrcClient } from "./irc/client/client.ts";
import { Status } from "./irc/state/types.ts";
import { useClientState } from "./ui/hooks.ts";
import { StatusFallback } from "./ui/StatusFallback.tsx";
import { decodeSkin, decodeTheme, Skin, Theme, usePref } from "./ui/prefs.ts";
import type { Appearance, ConnectRequest } from "./ui/types.ts";

// Kumo and its icons are most of the bundle; Classic users never download them.
const KumoChat = lazy(() => import("./kumo/KumoChat.tsx").then((m) => ({ default: m.KumoChat })));
const KumoConnect = lazy(() => import("./kumo/KumoConnect.tsx").then((m) => ({ default: m.KumoConnect })));

interface SessionProps {
  readonly client: IrcClient;
  readonly appearance: Appearance;
  readonly onClosed: () => void;
}

function Session({ client, appearance, onClosed }: SessionProps) {
  const state = useClientState(client);

  useEffect(() => {
    if (state.status === Status.Closed) onClosed();
  }, [state.status, onClosed]);

  useEffect(() => {
    const quit = () => client.stop("Page closed");
    // Uncaught errors from socket callbacks and event handlers, such as a failed invariant.
    const report = (event: ErrorEvent) => client.report(event.error instanceof Error ? event.error : new Error(event.message));
    window.addEventListener("pagehide", quit);
    window.addEventListener("error", report);

    return () => {
      window.removeEventListener("pagehide", quit);
      window.removeEventListener("error", report);
    };
  }, [client]);

  const Chat = appearance.skin === Skin.Classic ? ClassicChat : KumoChat;

  return (
    <StatusFallback client={client}>
      <Chat client={client} state={state} appearance={appearance} />
    </StatusFallback>
  );
}

export function App() {
  const [skin, setSkin] = usePref("skin", decodeSkin);
  const [theme, setTheme] = usePref("theme", decodeTheme);
  const [client, setClient] = useState<IrcClient | null>(null);

  useEffect(() => {
    document.documentElement.dataset.mode = skin === Skin.Classic ? Theme.Dark : theme;
    document.documentElement.dataset.skin = skin;
  }, [skin, theme]);

  const appearance: Appearance = { skin, toggleSkin: () => setSkin(skin === Skin.Classic ? Skin.Kumo : Skin.Classic), theme, setTheme };

  const connect = ({ nick, url, sasl }: ConnectRequest) => {
    const next = new IrcClient({ url, nick, realname: "nosplit web", sasl });
    next.start();
    setClient(next);
  };

  const Connect = skin === Skin.Classic ? ClassicConnect : KumoConnect;

  return (
    <Suspense fallback={<div className="h-dvh" />}>
      {client ? <Session client={client} appearance={appearance} onClosed={() => setClient(null)} /> : <Connect appearance={appearance} onConnect={connect} />}
    </Suspense>
  );
}
