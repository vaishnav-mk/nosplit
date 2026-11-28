import { Badge, Button, Sidebar } from "@cloudflare/kumo";
import { UsersIcon } from "@phosphor-icons/react";
import type { ClientState, IrcWindow } from "../irc/types.ts";
import { Formatted } from "../ui/Formatted.tsx";
import type { Appearance } from "../ui/types.ts";
import { SkinButton, ThemeButton } from "./Appearance.tsx";

interface ChatHeaderProps {
  readonly state: ClientState;
  readonly window: IrcWindow;
  readonly appearance: Appearance;
  readonly membersOpen: boolean;
  readonly onToggleMembers: () => void;
}

export function ChatHeader({ state, window: w, appearance, membersOpen, onToggleMembers }: ChatHeaderProps) {
  const title = w.kind === "status" ? state.server.network || state.server.name || "Server" : w.name;
  const subtitle = w.kind === "channel" ? w.topic : w.kind === "query" ? "Direct message" : "Server messages and command output";

  return (
    <header className="flex h-[58px] shrink-0 items-center gap-1 border-b border-kumo-line px-2 sm:px-3">
      <Sidebar.Trigger aria-label="Toggle channel list" />
      <div className="ml-1 min-w-0 flex-1">
        <h1 className="truncate leading-tight font-semibold">{title}</h1>
        <p className="truncate text-xs text-kumo-subtle" title={subtitle}>
          {subtitle ? <Formatted text={subtitle} /> : "No topic"}
        </p>
      </div>
      {state.status !== "connected" && (
        <Badge variant="warning" appearance="dot" className="shrink-0">
          {state.status === "reconnecting" ? "Reconnecting" : "Connecting"}
        </Badge>
      )}
      {w.kind === "channel" && (
        <Button variant={membersOpen ? "secondary" : "ghost"} icon={UsersIcon} aria-pressed={membersOpen} aria-label={`${w.members.size} members`} onClick={onToggleMembers}>
          <span aria-hidden="true">{w.members.size}</span>
        </Button>
      )}
      <ThemeButton appearance={appearance} />
      <SkinButton appearance={appearance} />
    </header>
  );
}
