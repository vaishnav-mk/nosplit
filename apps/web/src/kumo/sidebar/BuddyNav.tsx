import { Badge, cn, Sidebar, useSidebar } from "@cloudflare/kumo";
import { UserPlusIcon, XIcon } from "@phosphor-icons/react";
import { isValidNick } from "@nosplit/protocol";
import type { IrcClient } from "../../irc/client/client.ts";
import { unwatchNick, watchNick } from "../../irc/client/gui.ts";
import { hasName, toggleName } from "../../irc/state/actions.ts";
import { idOf } from "../../irc/state/state.ts";
import { Presence, type ClientState } from "../../irc/state/types.ts";
import { IconButton } from "../parts/IconButton.tsx";
import type { Prompt } from "../parts/PromptDialog.tsx";

const LABEL = { [Presence.Online]: "online", [Presence.Offline]: "offline", [Presence.Full]: "not watched, the list is full" };

interface BuddyNavProps {
  readonly client: IrcClient;
  readonly state: ClientState;
  readonly buddies: readonly string[];
  readonly setBuddies: (next: readonly string[]) => void;
  readonly onSelect: (nick: string) => void;
  readonly onPrompt: (prompt: Prompt) => void;
}

/** The buddy list: saved nicks, MONITORed, online first. */
export function BuddyNav({ client, state, buddies, setBuddies, onSelect, onPrompt }: BuddyNavProps) {
  const { setOpenMobile } = useSidebar();

  const rows = buddies
    .map((nick) => ({ nick, presence: state.monitor.get(idOf(state, nick))?.presence }))
    .toSorted((a, b) => Number(b.presence === Presence.Online) - Number(a.presence === Presence.Online) || a.nick.localeCompare(b.nick));

  const online = rows.filter((r) => r.presence === Presence.Online).length;

  const add = () =>
    onPrompt({
      title: "Add a buddy",
      description: "You'll see when they come online. Saved in this browser.",
      label: "Nick",
      initial: "",
      submit: "Add",
      check: (nick) => (!isValidNick(nick, 30) ? "Not a valid nick" : hasName(state, buddies, nick) ? "Already a buddy" : ""),
      onSubmit: (nick) => {
        setBuddies([...buddies, nick]);
        watchNick(client, nick);
      },
    });

  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>
        Buddies
        {buddies.length > 0 && <span className="ml-1 font-normal">· {online} online</span>}
      </Sidebar.GroupLabel>
      <Sidebar.Menu>
        {rows.map(({ nick, presence }) => (
          <Sidebar.MenuItem key={nick} className="group/item">
            <Sidebar.MenuButton
              icon={<span aria-hidden="true" className={cn("m-1 size-2 rounded-full", presence === Presence.Online ? "bg-kumo-success" : "border-[1.5px] border-current text-kumo-subtle")} />}
              onClick={() => {
                onSelect(nick);
                setOpenMobile(false);
              }}
              aria-label={`${nick}, ${presence ? LABEL[presence] : "checking"}`}
            >
              <span className={presence === Presence.Online ? "truncate" : "truncate text-kumo-subtle"}>{nick}</span>
              {presence === Presence.Full && (
                <Badge variant="warning" className="ml-auto">
                  Full
                </Badge>
              )}
            </Sidebar.MenuButton>
            <IconButton
              variant="ghost"
              size="sm"
              icon={XIcon}
              label={`Remove ${nick} from buddies`}
              onClick={() => {
                setBuddies(toggleName(state, buddies, nick));
                unwatchNick(client, nick);
              }}
              className="absolute top-1/2 right-1 -translate-y-1/2 md:opacity-0 md:group-focus-within/item:opacity-100 md:group-hover/item:opacity-100"
            />
          </Sidebar.MenuItem>
        ))}
        <Sidebar.MenuButton icon={UserPlusIcon} onClick={add}>
          Add a buddy
        </Sidebar.MenuButton>
      </Sidebar.Menu>
    </Sidebar.Group>
  );
}
