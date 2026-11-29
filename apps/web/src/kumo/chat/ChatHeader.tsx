import { Badge, Button, Sidebar } from "@cloudflare/kumo";
import { StarIcon, UsersIcon } from "@phosphor-icons/react";
import { match } from "ts-pattern";
import type { IrcClient } from "../../irc/client/client.ts";
import { canSetTopic } from "../../irc/state/actions.ts";
import { Status, WindowKind, type ClientState, type IrcWindow } from "../../irc/state/types.ts";
import type { Appearance } from "../../ui/types.ts";
import { SkinButton, ThemeButton } from "../parts/Appearance.tsx";
import { IconButton } from "../parts/IconButton.tsx";
import { TopicLine } from "./TopicLine.tsx";

interface ChatHeaderProps {
  readonly client: IrcClient;
  readonly state: ClientState;
  readonly window: IrcWindow;
  readonly appearance: Appearance;
  readonly membersOpen: boolean;
  readonly onToggleMembers: () => void;
  readonly favourite: boolean;
  readonly onToggleFavourite: () => void;
}

export function ChatHeader({ client, state, window: w, appearance, membersOpen, onToggleMembers, favourite, onToggleFavourite }: ChatHeaderProps) {
  const title = w.kind === WindowKind.Status ? state.server.network || state.server.name || "Server" : w.name;
  const channel = w.kind === WindowKind.Channel;

  const subtitle = match(w.kind)
    .with(WindowKind.Channel, () => w.topic)
    .with(WindowKind.Query, () => "Direct message")
    .with(WindowKind.Status, () => "Server messages and command output")
    .exhaustive();

  return (
    <header className="flex h-[58px] shrink-0 items-center gap-1 border-b border-kumo-line px-2 sm:px-3">
      <Sidebar.Trigger aria-label="Toggle channel list" />
      <div className="ml-1 min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <h1 className="truncate leading-tight font-semibold">{title}</h1>
          {channel && w.modes && (
            <span className="shrink-0 font-mono text-xs text-kumo-subtle" title="Channel modes">
              +{w.modes}
            </span>
          )}
          {channel && (
            <IconButton
              variant="ghost"
              size="sm"
              icon={<StarIcon weight={favourite ? "fill" : "regular"} />}
              label={favourite ? `Unstar ${w.name}` : `Star ${w.name}: join it on every connect`}
              onClick={onToggleFavourite}
              className={favourite ? "shrink-0 text-kumo-warning" : "shrink-0 text-kumo-subtle"}
            />
          )}
        </div>
        <TopicLine key={w.id} client={client} window={w} text={subtitle} editable={channel && canSetTopic(state, w)} />
      </div>
      {state.status !== Status.Connected && (
        <Badge variant="warning" appearance="dot" className="shrink-0">
          {state.status === Status.Reconnecting ? "Reconnecting" : "Connecting"}
        </Badge>
      )}
      {channel && (
        <Button variant={membersOpen ? "secondary" : "ghost"} icon={UsersIcon} aria-pressed={membersOpen} aria-label={`${w.members.size} members`} onClick={onToggleMembers}>
          <span aria-hidden="true">{w.members.size}</span>
        </Button>
      )}
      <ThemeButton appearance={appearance} />
      <SkinButton appearance={appearance} />
    </header>
  );
}
