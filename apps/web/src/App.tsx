import { useEffect, useState } from "react";
import { TooltipProvider } from "@cloudflare/kumo";
import { ClassicChat } from "./classic/ClassicChat.tsx";
import { ClassicConnect } from "./classic/ClassicConnect.tsx";
import { IrcClient } from "./irc/client.ts";
import { KumoChat } from "./kumo/KumoChat.tsx";
import { KumoConnect } from "./kumo/KumoConnect.tsx";
import { useClientState } from "./ui/hooks.ts";
import { decodeSkin, decodeTheme, usePref } from "./ui/prefs.ts";
import type { Appearance, ConnectRequest } from "./ui/types.ts";

interface SessionProps {
  readonly client: IrcClient;
  readonly appearance: Appearance;
  readonly onClosed: () => void;
}

function Session({ client, appearance, onClosed }: SessionProps) {
  const state = useClientState(client);

  useEffect(() => {
    if (state.status === "closed") onClosed();
  }, [state.status, onClosed]);

  useEffect(() => {
    const quit = () => client.stop("Page closed");
    window.addEventListener("pagehide", quit);

    return () => window.removeEventListener("pagehide", quit);
  }, [client]);

  const Chat = appearance.skin === "classic" ? ClassicChat : KumoChat;

  return <Chat client={client} state={state} appearance={appearance} />;
}

export function App() {
  const [skin, setSkin] = usePref("skin", decodeSkin);
  const [theme, setTheme] = usePref("theme", decodeTheme);
  const [client, setClient] = useState<IrcClient | null>(null);

  useEffect(() => {
    document.documentElement.dataset.mode = skin === "classic" ? "dark" : theme;
    document.documentElement.dataset.skin = skin;
  }, [skin, theme]);

  const appearance: Appearance = { skin, toggleSkin: () => setSkin(skin === "classic" ? "kumo" : "classic"), theme, setTheme };

  const connect = ({ nick, url }: ConnectRequest) => {
    const next = new IrcClient({ url, nick, realname: "nosplit web" });
    next.start();
    setClient(next);
  };

  if (client) {
    return (
      <TooltipProvider>
        <Session client={client} appearance={appearance} onClosed={() => setClient(null)} />
      </TooltipProvider>
    );
  }

  const Connect = skin === "classic" ? ClassicConnect : KumoConnect;

  return (
    <TooltipProvider>
      <Connect appearance={appearance} onConnect={connect} />
    </TooltipProvider>
  );
}
