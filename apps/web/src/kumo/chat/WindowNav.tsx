import { useState } from "react";
import { Badge, Sidebar, useSidebar } from "@cloudflare/kumo";
import { ChatCircleIcon, HardDrivesIcon, HashIcon, PlusIcon } from "@phosphor-icons/react";
import { match } from "ts-pattern";
import type { IrcClient } from "../../irc/client/client.ts";
import { WindowKind, type ClientState, type IrcWindow } from "../../irc/state/types.ts";
import { JoinDialog } from "./JoinDialog.tsx";

interface ItemProps {
  readonly window: IrcWindow;
  readonly active: boolean;
  readonly onSelect: (id: string) => void;
}

function Item({ window: w, active, onSelect }: ItemProps) {
  const [icon, label] = match(w.kind)
    .with(WindowKind.Channel, () => [HashIcon, w.name.replace(/^#/, "")] as const)
    .with(WindowKind.Query, () => [ChatCircleIcon, w.name] as const)
    .with(WindowKind.Status, () => [HardDrivesIcon, "Server"] as const)
    .exhaustive();

  const count = w.highlights || w.unread;

  return (
    <Sidebar.MenuButton icon={icon} active={active} onClick={() => onSelect(w.id)} aria-current={active ? "page" : undefined}>
      <span className={w.unread > 0 ? "truncate font-semibold text-kumo-default" : "truncate"}>{label}</span>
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
}

export function WindowNav({ client, state }: WindowNavProps) {
  const { setOpenMobile } = useSidebar();
  const [joining, setJoining] = useState(false);

  const select = (id: string) => {
    client.activate(id);
    setOpenMobile(false);
  };

  const group = (kind: IrcWindow["kind"]) =>
    state.windows.flatMap((w) => (w.kind === kind ? [<Item key={w.id} window={w} active={w.id === state.active} onSelect={select} />] : []));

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
          <Sidebar.MenuButton icon={PlusIcon} onClick={() => setJoining(true)}>
            Join a channel
          </Sidebar.MenuButton>
        </Sidebar.Menu>
      </Sidebar.Group>
      {queries.length > 0 && (
        <Sidebar.Group>
          <Sidebar.GroupLabel>Direct messages</Sidebar.GroupLabel>
          <Sidebar.Menu>{queries}</Sidebar.Menu>
        </Sidebar.Group>
      )}
      <JoinDialog client={client} open={joining} onOpenChange={setJoining} />
    </Sidebar.Content>
  );
}
