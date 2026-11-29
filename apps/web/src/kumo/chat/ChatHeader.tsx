import { Badge, Button, Sidebar } from "@cloudflare/kumo";
import { UsersIcon } from "@phosphor-icons/react";
import { match } from "ts-pattern";
import { Status, WindowKind, type ClientState, type IrcWindow } from "../../irc/state/types.ts";
import { Formatted } from "../../ui/Formatted.tsx";
import type { Appearance } from "../../ui/types.ts";
import { SkinButton, ThemeButton } from "../parts/Appearance.tsx";

interface ChatHeaderProps {
  readonly state: ClientState;
  readonly window: IrcWindow;
  readonly appearance: Appearance;
  readonly membersOpen: boolean;
  readonly onToggleMembers: () => void;
}

export function ChatHeader({ state, window: w, appearance, membersOpen, onToggleMembers }: ChatHeaderProps) {
  const title = w.kind === WindowKind.Status ? state.server.network || state.server.name || "Server" : w.name;

  const subtitle = match(w.kind)
    .with(WindowKind.Channel, () => w.topic)
    .with(WindowKind.Query, () => "Direct message")
    .with(WindowKind.Status, () => "Server messages and command output")
    .exhaustive();

  return (
    <header className="flex h-[58px] shrink-0 items-center gap-1 border-b border-kumo-line px-2 sm:px-3">
      <Sidebar.Trigger aria-label="Toggle channel list" />
      <div className="ml-1 min-w-0 flex-1">
        <h1 className="truncate leading-tight font-semibold">{title}</h1>
        <p className="truncate text-xs text-kumo-subtle" title={subtitle}>
          {subtitle ? <Formatted text={subtitle} /> : "No topic"}
        </p>
      </div>
      {state.status !== Status.Connected && (
        <Badge variant="warning" appearance="dot" className="shrink-0">
          {state.status === Status.Reconnecting ? "Reconnecting" : "Connecting"}
        </Badge>
      )}
      {w.kind === WindowKind.Channel && (
        <Button variant={membersOpen ? "secondary" : "ghost"} icon={UsersIcon} aria-pressed={membersOpen} aria-label={`${w.members.size} members`} onClick={onToggleMembers}>
          <span aria-hidden="true">{w.members.size}</span>
        </Button>
      )}
      <ThemeButton appearance={appearance} />
      <SkinButton appearance={appearance} />
    </header>
  );
}
