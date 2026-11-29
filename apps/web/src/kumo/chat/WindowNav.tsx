import { useState, type ReactNode } from "react";
import { Badge, Sidebar, useSidebar } from "@cloudflare/kumo";
import { ChatCircleIcon, HardDrivesIcon, HashIcon, ListMagnifyingGlassIcon, PlusIcon, StarIcon } from "@phosphor-icons/react";
import { match } from "ts-pattern";
import { line, type IrcClient } from "../../irc/client/client.ts";
import { hasName } from "../../irc/state/actions.ts";
import { findWindow, idOf } from "../../irc/state/state.ts";
import { WindowKind, type ClientState, type IrcWindow } from "../../irc/state/types.ts";
import { ChannelBrowser } from "../dialogs/ChannelBrowser.tsx";
import { JoinDialog } from "./JoinDialog.tsx";

interface ItemProps {
  readonly window: IrcWindow;
  readonly active: boolean;
  readonly favourite: boolean;
  readonly onSelect: (id: string) => void;
}

function Item({ window: w, active, favourite, onSelect }: ItemProps) {
  const [icon, label] = match(w.kind)
    .with(WindowKind.Channel, () => [HashIcon, w.name.replace(/^#/, "")] as const)
    .with(WindowKind.Query, () => [ChatCircleIcon, w.name] as const)
    .with(WindowKind.Status, () => [HardDrivesIcon, "Server"] as const)
    .exhaustive();

  const count = w.highlights || w.unread;

  return (
    <Sidebar.MenuButton icon={icon} active={active} onClick={() => onSelect(w.id)} aria-current={active ? "page" : undefined}>
      <span className={w.unread > 0 ? "truncate font-semibold text-kumo-default" : "truncate"}>{label}</span>
      {favourite && <StarIcon weight="fill" className="shrink-0 text-kumo-warning" aria-label="Favourite" />}
      {count > 0 && (
        <Badge variant={w.highlights > 0 ? "red" : "neutral"} className="ml-auto" aria-label={`${count} ${w.highlights > 0 ? "mentions" : "unread"}`}>
          {count > 99 ? "99+" : count}
        </Badge>
      )}
      {!w.joined && w.kind === WindowKind.Channel && <span className="ml-auto text-xs text-kumo-subtle">Left</span>}
    </Sidebar.MenuButton>
  );
}

interface WindowNavProps {
  readonly client: IrcClient;
  readonly state: ClientState;
  readonly favourites: readonly string[];
  /** More sidebar groups, after direct messages. */
  readonly children: ReactNode;
}

export function WindowNav({ client, state, favourites, children }: WindowNavProps) {
  const { setOpenMobile } = useSidebar();
  const [joining, setJoining] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  // Starred channels without a window (parted since): one click joins them again.
  const away = favourites.filter((name) => !findWindow(state, idOf(state, name)));

  const select = (id: string) => {
    client.activate(id);
    setOpenMobile(false);
  };

  const group = (kind: IrcWindow["kind"]) =>
    state.windows.flatMap((w) => (w.kind === kind ? [<Item key={w.id} window={w} active={w.id === state.active} favourite={w.kind === WindowKind.Channel && hasName(state, favourites, w.name)} onSelect={select} />] : []));

  const queries = group(WindowKind.Query);

  return (
    <Sidebar.Content>
      <Sidebar.Group>
        <Sidebar.Menu>{group(WindowKind.Status)}</Sidebar.Menu>
      </Sidebar.Group>
      <Sidebar.Group>
        <Sidebar.GroupLabel>Channels</Sidebar.GroupLabel>
        <Sidebar.Menu>
          {group(WindowKind.Channel)}
          {away.map((name) => (
            <Sidebar.MenuButton key={name} icon={StarIcon} onClick={() => client.send(line("JOIN", name))} aria-label={`Join favourite ${name}`}>
              <span className="truncate text-kumo-subtle">{name.replace(/^#/, "")}</span>
              <span className="ml-auto text-xs text-kumo-subtle">Join</span>
            </Sidebar.MenuButton>
          ))}
          <Sidebar.MenuButton icon={PlusIcon} onClick={() => setJoining(true)}>
            Join a channel
          </Sidebar.MenuButton>
          <Sidebar.MenuButton icon={ListMagnifyingGlassIcon} onClick={() => setBrowsing(true)}>
            Browse channels
          </Sidebar.MenuButton>
        </Sidebar.Menu>
      </Sidebar.Group>
      {queries.length > 0 && (
        <Sidebar.Group>
          <Sidebar.GroupLabel>Direct messages</Sidebar.GroupLabel>
          <Sidebar.Menu>{queries}</Sidebar.Menu>
        </Sidebar.Group>
      )}
      {children}
      <JoinDialog client={client} open={joining} onOpenChange={setJoining} />
      <ChannelBrowser client={client} list={state.list} open={browsing} onOpenChange={setBrowsing} />
    </Sidebar.Content>
  );
}
