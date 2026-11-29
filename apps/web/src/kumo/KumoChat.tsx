import { useState } from "react";
import { Sidebar, TooltipProvider } from "@cloudflare/kumo";
import "./kumo.css";
import { SignOutIcon } from "@phosphor-icons/react";
import { activeWindow } from "../irc/state/state.ts";
import { Status, WindowKind } from "../irc/state/types.ts";
import { useMedia, useWindowKeys } from "../ui/hooks.ts";
import { Theme } from "../ui/prefs.ts";
import type { ChatProps } from "../ui/types.ts";
import { useComposer } from "../ui/useComposer.ts";
import { ChatHeader } from "./chat/ChatHeader.tsx";
import { Composer } from "./chat/Composer.tsx";
import { MemberList } from "./chat/MemberList.tsx";
import { WindowNav } from "./chat/WindowNav.tsx";
import { MessageList } from "./messages/MessageList.tsx";
import { Avatar } from "./parts/Avatar.tsx";
import { IconButton } from "./parts/IconButton.tsx";
import { Logo } from "./parts/Logo.tsx";

export function KumoChat({ client, state, appearance }: ChatProps) {
  const wide = useMedia("(min-width: 1024px)");
  const [membersChoice, setMembersOpen] = useState<boolean | null>(null);
  const membersOpen = membersChoice ?? wide;
  const w = activeWindow(state);

  useWindowKeys(client);

  const composer = useComposer(client, (line) => {
    if (/^\/skin\b/i.test(line)) appearance.toggleSkin();
    else if (/^\/theme\b/i.test(line)) appearance.setTheme(appearance.theme === Theme.Dark ? Theme.Light : Theme.Dark);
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
          <WindowNav client={client} state={state} />
          <Sidebar.Footer>
            <Avatar nick={state.nick} size="sm" />
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-medium">{state.nick}</div>
              <div className="truncate text-xs text-kumo-subtle">{state.away ? "Away" : state.status === Status.Connected ? "Online" : "Offline"}</div>
            </div>
            <IconButton variant="ghost" size="base" icon={SignOutIcon} label="Disconnect" onClick={() => client.stop()} />
          </Sidebar.Footer>
        </Sidebar>
        <main className="flex h-dvh min-w-0 flex-1 flex-col bg-kumo-base">
          <ChatHeader state={state} window={w} appearance={appearance} membersOpen={membersOpen} onToggleMembers={() => setMembersOpen(!membersOpen)} />
          <div className="flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              <MessageList window={w} onTop={() => client.loadOlder(w.id)} />
              <Composer window={w} composer={composer} />
            </div>
            {membersOpen && w.kind === WindowKind.Channel && (
              <>
                <div aria-hidden="true" className="fixed inset-0 z-20 bg-kumo-recessed opacity-70 lg:hidden" onClick={() => setMembersOpen(false)} />
                <MemberList client={client} window={w} server={state.server} onClose={() => setMembersOpen(false)} />
              </>
            )}
          </div>
        </main>
      </Sidebar.Provider>
    </TooltipProvider>
  );
}
