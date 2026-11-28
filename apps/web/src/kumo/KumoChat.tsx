import { useState } from "react";
import { Sidebar, TooltipProvider } from "@cloudflare/kumo";
import "./kumo.css";
import { SignOutIcon } from "@phosphor-icons/react";
import { activeWindow } from "../irc/state.ts";
import { useMedia, useWindowKeys } from "../ui/hooks.ts";
import type { ChatProps } from "../ui/types.ts";
import { useComposer } from "../ui/useComposer.ts";
import { Avatar } from "./Avatar.tsx";
import { ChatHeader } from "./ChatHeader.tsx";
import { IconButton } from "./IconButton.tsx";
import { Composer } from "./Composer.tsx";
import { Logo } from "./Logo.tsx";
import { MemberList } from "./MemberList.tsx";
import { MessageList } from "./MessageList.tsx";
import { WindowNav } from "./WindowNav.tsx";

export function KumoChat({ client, state, appearance }: ChatProps) {
  const wide = useMedia("(min-width: 1024px)");
  const [membersChoice, setMembersOpen] = useState<boolean | null>(null);
  const membersOpen = membersChoice ?? wide;
  const w = activeWindow(state);

  useWindowKeys(client);

  const composer = useComposer(client, (line) => {
    if (/^\/skin\b/i.test(line)) appearance.toggleSkin();
    else if (/^\/theme\b/i.test(line)) appearance.setTheme(appearance.theme === "dark" ? "light" : "dark");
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
              <div className="truncate text-xs text-kumo-subtle">{state.away ? "Away" : state.status === "connected" ? "Online" : "Offline"}</div>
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
            {membersOpen && w.kind === "channel" && (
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
