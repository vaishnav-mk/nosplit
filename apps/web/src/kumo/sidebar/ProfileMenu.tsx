import { DropdownMenu, Sidebar } from "@cloudflare/kumo";
import { CaretUpDownIcon, MoonIcon, SignOutIcon, SunIcon, UserIcon } from "@phosphor-icons/react";
import { isValidNick } from "@nosplit/protocol";
import { line, type IrcClient } from "../../irc/client/client.ts";
import { Status, type ClientState } from "../../irc/state/types.ts";
import { Avatar } from "../parts/Avatar.tsx";
import type { Prompt } from "../parts/PromptDialog.tsx";

interface ProfileMenuProps {
  readonly client: IrcClient;
  readonly state: ClientState;
  readonly onPrompt: (prompt: Prompt) => void;
}

/** The sidebar footer: our nick, and a menu to change it, go away or come back, and disconnect. */
export function ProfileMenu({ client, state, onPrompt }: ProfileMenuProps) {
  const status = state.away ? "Away" : state.status === Status.Connected ? "Online" : "Offline";

  const trigger = (
    <button
      type="button"
      className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg p-1.5 text-left hover:bg-kumo-tint focus-visible:ring-2 focus-visible:ring-kumo-focus focus-visible:outline-none data-[popup-open]:bg-kumo-tint"
    />
  );

  return (
    <Sidebar.Footer>
      <DropdownMenu>
        <DropdownMenu.Trigger render={trigger} aria-label={`${state.nick}, ${status}: profile menu`}>
          <Avatar nick={state.nick} size="sm" />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-medium">{state.nick}</span>
            <span className="block truncate text-xs text-kumo-subtle">{status}</span>
          </span>
          <CaretUpDownIcon aria-hidden="true" className="shrink-0 text-kumo-subtle" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content side="top" align="start" className="min-w-56">
          <DropdownMenu.Item
            icon={UserIcon}
            onClick={() =>
              onPrompt({
                title: "Change nick",
                description: "Everyone in your channels sees the change.",
                label: "Nick",
                initial: state.nick,
                submit: "Change",
                check: (nick) => (isValidNick(nick, 30) ? "" : "Not a valid nick"),
                onSubmit: (nick) => client.send(line("NICK", nick)),
              })
            }
          >
            Change nick
          </DropdownMenu.Item>
          {state.away ? (
            <DropdownMenu.Item icon={SunIcon} onClick={() => client.send(line("AWAY"))}>
              I'm back
            </DropdownMenu.Item>
          ) : (
            <DropdownMenu.Item
              icon={MoonIcon}
              onClick={() =>
                onPrompt({
                  title: "Set away",
                  description: "People who message you or look you up see this.",
                  label: "Message",
                  initial: "Away",
                  submit: "Set away",
                  check: (text) => (text === "" ? "Enter a message" : ""),
                  onSubmit: (text) => client.send(line("AWAY", text)),
                })
              }
            >
              Set away…
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Separator />
          <DropdownMenu.Item icon={SignOutIcon} variant="danger" onClick={() => client.stop()}>
            Disconnect
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu>
    </Sidebar.Footer>
  );
}
