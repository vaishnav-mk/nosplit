import { useState } from "react";
import { Sidebar, TooltipProvider } from "@cloudflare/kumo";
import "./kumo.css";
import { requestWhois } from "../irc/client/gui.ts";
import { hasName, toggleName } from "../irc/state/actions.ts";
import { activeWindow } from "../irc/state/state.ts";
import { WindowKind } from "../irc/state/types.ts";
import { useMedia, useWindowKeys } from "../ui/hooks.ts";
import { ListPref, Theme } from "../ui/prefs.ts";
import type { ChatProps } from "../ui/types.ts";
import { useComposer } from "../ui/useComposer.ts";
import { ChatHeader } from "./chat/ChatHeader.tsx";
import { Composer } from "./chat/Composer.tsx";
import { MemberList } from "./chat/MemberList.tsx";
import { WindowNav } from "./chat/WindowNav.tsx";
import { WhoisDialog } from "./dialogs/WhoisDialog.tsx";
import { MessageList } from "./messages/MessageList.tsx";
import { Logo } from "./parts/Logo.tsx";
import { PromptDialog, type Prompt } from "./parts/PromptDialog.tsx";
import { useList } from "./parts/useList.ts";
import { BuddyNav } from "./sidebar/BuddyNav.tsx";
import { ProfileMenu } from "./sidebar/ProfileMenu.tsx";

export function KumoChat({ client, state, appearance }: ChatProps) {
  const wide = useMedia("(min-width: 1024px)");
  const [membersChoice, setMembersOpen] = useState<boolean | null>(null);
  const [whois, setWhois] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [favourites, setFavourites] = useList(ListPref.Favourites);
  const [buddies, setBuddies] = useList(ListPref.Buddies);
  const membersOpen = membersChoice ?? wide;
  const w = activeWindow(state);

  useWindowKeys(client);

  const lookUp = (nick: string) => {
    requestWhois(client, nick);
    setWhois(nick);
  };

  const query = (nick: string) => client.submit(`/query ${nick}`);

  const composer = useComposer(client, (line) => {
    const whoisArg = /^\/(?:whois|wi)(?:\s+(\S+))?\s*$/i.exec(line);
    const target = whoisArg ? (whoisArg[1] ?? (w.kind === WindowKind.Query ? w.name : "")) : "";

    if (/^\/skin\b/i.test(line)) appearance.toggleSkin();
    else if (/^\/theme\b/i.test(line)) appearance.setTheme(appearance.theme === Theme.Dark ? Theme.Light : Theme.Dark);
    else if (target !== "") lookUp(target);
    else return false;

    return true;
  });

  return (
    <TooltipProvider>
      <Sidebar.Provider defaultOpen collapsible="offcanvas" className="h-dvh bg-kumo-canvas text-kumo-default">
        <Sidebar>
          <Sidebar.Header>
            <Logo size="sm" />
            <span className="ml-1 truncate font-semibold">nosplit</span>
            {state.server.network.toLowerCase() !== "nosplit" && <span className="truncate text-sm text-kumo-subtle">{state.server.network}</span>}
          </Sidebar.Header>
          <WindowNav client={client} state={state} favourites={favourites}>
            <BuddyNav client={client} state={state} buddies={buddies} setBuddies={setBuddies} onSelect={query} onPrompt={setPrompt} />
          </WindowNav>
          <ProfileMenu client={client} state={state} onPrompt={setPrompt} />
        </Sidebar>
        <main className="flex h-dvh min-w-0 flex-1 flex-col bg-kumo-base">
          <ChatHeader
            client={client}
            state={state}
            window={w}
            appearance={appearance}
            membersOpen={membersOpen}
            onToggleMembers={() => setMembersOpen(!membersOpen)}
            favourite={hasName(state, favourites, w.name)}
            onToggleFavourite={() => setFavourites(toggleName(state, favourites, w.name))}
          />
          <div className="flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              <MessageList window={w} onTop={() => client.loadOlder(w.id)} />
              <Composer window={w} composer={composer} />
            </div>
            {membersOpen && w.kind === WindowKind.Channel && (
              <>
                <div aria-hidden="true" className="fixed inset-0 z-20 bg-kumo-recessed opacity-70 lg:hidden" onClick={() => setMembersOpen(false)} />
                <MemberList client={client} state={state} window={w} onClose={() => setMembersOpen(false)} onWhois={lookUp} onPrompt={setPrompt} />
              </>
            )}
          </div>
        </main>
      </Sidebar.Provider>
      <WhoisDialog state={state} nick={whois} onClose={() => setWhois(null)} onQuery={(nick) => {
          setWhois(null);
          query(nick);
        }} />
      <PromptDialog prompt={prompt} onClose={() => setPrompt(null)} />
    </TooltipProvider>
  );
}
