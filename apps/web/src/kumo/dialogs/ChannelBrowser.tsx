import { useEffect, useState } from "react";
import { Button, Dialog, Input, Loader } from "@cloudflare/kumo";
import { ArrowClockwiseIcon, UsersIcon } from "@phosphor-icons/react";
import { line, type IrcClient } from "../../irc/client/client.ts";
import { requestList } from "../../irc/client/gui.ts";
import { browseChannels } from "../../irc/state/actions.ts";
import type { ChannelList } from "../../irc/state/types.ts";
import { Formatted } from "../../ui/Formatted.tsx";

// shortcut: renders the first 200 matches, searching narrows the rest; virtualise if lists get that big.
const SHOWN = 200;

interface ChannelBrowserProps {
  readonly client: IrcClient;
  readonly list: ChannelList;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

/** LIST as a searchable dialog; picking a channel joins it. */
export function ChannelBrowser({ client, list, open, onOpenChange }: ChannelBrowserProps) {
  const [query, setQuery] = useState("");
  const matches = browseChannels(list.entries, query);

  useEffect(() => {
    if (open) requestList(client);
  }, [open, client]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog size="lg" className="flex max-h-[85dvh] flex-col p-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <Dialog.Title className="text-lg font-semibold">Browse channels</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-kumo-subtle">
              {list.loading ? "Fetching the channel list…" : `${list.entries.length} channels, biggest first.`}
            </Dialog.Description>
          </div>
          <Button variant="ghost" icon={ArrowClockwiseIcon} disabled={list.loading} onClick={() => requestList(client)}>
            Refresh
          </Button>
        </div>
        <Input className="mt-4" aria-label="Search channels" placeholder="Search names and topics" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" spellCheck={false} autoFocus />
        <ul aria-label="Channels" aria-busy={list.loading} className="-mx-2 mt-3 min-h-0 flex-1 overflow-y-auto">
          {matches.slice(0, SHOWN).map((entry) => (
            <li key={entry.name}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-start gap-3 rounded-lg px-2 py-2 text-left hover:bg-kumo-tint focus-visible:ring-2 focus-visible:ring-kumo-focus focus-visible:outline-none"
                onClick={() => {
                  client.send(line("JOIN", entry.name));
                  onOpenChange(false);
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{entry.name}</span>
                  <span className="block truncate text-xs text-kumo-subtle">{entry.topic ? <Formatted text={entry.topic} /> : "No topic"}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-xs text-kumo-subtle" aria-label={`${entry.users} users`}>
                  <UsersIcon aria-hidden="true" />
                  {entry.users}
                </span>
              </button>
            </li>
          ))}
          {list.loading && list.entries.length === 0 && (
            <li className="flex justify-center py-6">
              <Loader />
            </li>
          )}
          {!list.loading && matches.length === 0 && <li className="px-2 py-6 text-center text-sm text-kumo-subtle">{query ? "No channels match." : "No channels yet."}</li>}
          {matches.length > SHOWN && <li className="px-2 py-2 text-center text-xs text-kumo-subtle">{matches.length - SHOWN} more; search to narrow down.</li>}
        </ul>
      </Dialog>
    </Dialog.Root>
  );
}
