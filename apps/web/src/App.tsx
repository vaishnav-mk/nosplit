import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ClassicChat } from "./classic/ClassicChat.tsx";
import { ClassicConnect } from "./classic/ClassicConnect.tsx";
import type { IrcClient } from "./irc/client/client.ts";
import { Status } from "./irc/state/types.ts";
import { useClientState } from "./ui/hooks.ts";
import { StatusFallback } from "./ui/StatusFallback.tsx";
import { decodeSkin, decodeTheme, Skin, Theme, usePref } from "./ui/prefs.ts";
import { clearSession, openClient, saveSession } from "./ui/session.ts";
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
  // Set when the page goes away, so a refresh keeps the saved session and /quit doesn't.
  const leaving = useRef(false);

  useEffect(() => client.store.subscribe(() => saveSession(client.options.url, client.store.get())), [client]);

  useEffect(() => {
    if (state.status !== Status.Closed) return;

    if (!leaving.current) clearSession();
    onClosed();
  }, [state.status, onClosed]);

  useEffect(() => {
    const quit = () => {
      leaving.current = true;
      client.stop("Page closed");
    };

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

export function App({ restored }: { readonly restored: IrcClient | null }) {
  const [skin, setSkin] = usePref("skin", decodeSkin);
  const [theme, setTheme] = usePref("theme", decodeTheme);
  const [client, setClient] = useState<IrcClient | null>(restored);

  useEffect(() => {
    document.documentElement.dataset.mode = skin === Skin.Classic ? Theme.Dark : theme;
    document.documentElement.dataset.skin = skin;
  }, [skin, theme]);

  const appearance: Appearance = { skin, toggleSkin: () => setSkin(skin === Skin.Classic ? Skin.Kumo : Skin.Classic), theme, setTheme };

  const Connect = skin === Skin.Classic ? ClassicConnect : KumoConnect;

  return (
    <Suspense fallback={<div className="h-dvh" />}>
      {client ? <Session client={client} appearance={appearance} onClosed={() => setClient(null)} /> : <Connect appearance={appearance} onConnect={(request: ConnectRequest) => setClient(openClient(request))} />}
    </Suspense>
  );
}
