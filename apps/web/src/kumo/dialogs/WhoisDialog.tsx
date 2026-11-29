import type { ReactNode } from "react";
import { Badge, Button, Dialog, Loader } from "@cloudflare/kumo";
import { ChatCircleIcon } from "@phosphor-icons/react";
import { idOf } from "../../irc/state/state.ts";
import type { ClientState } from "../../irc/state/types.ts";
import { Formatted } from "../../ui/Formatted.tsx";
import { Avatar } from "../parts/Avatar.tsx";

interface WhoisDialogProps {
  readonly state: ClientState;
  /** The nick shown, null while closed. */
  readonly nick: string | null;
  readonly onClose: () => void;
  readonly onQuery: (nick: string) => void;
}

function idle(seconds: number): string {
  const d = Math.floor(seconds / 86400),
    h = Math.floor(seconds / 3600) % 24,
    m = Math.floor(seconds / 60) % 60;

  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${seconds % 60}s` : `${seconds}s`;
}

/** One WHOIS reply as a card; fills in as the numerics arrive. */
export function WhoisDialog({ state, nick, onClose, onQuery }: WhoisDialogProps) {
  const w = nick === null ? undefined : state.whois.get(idOf(state, nick));

  const rows: [string, ReactNode][] = w
    ? [
        ["Real name", w.realname && <Formatted text={w.realname} />],
        ["Address", w.user && `${w.user}@${w.host}`],
        ["Actually", w.actually],
        ["Account", w.account],
        ["Server", w.server && `${w.server}${w.serverInfo ? ` (${w.serverInfo})` : ""}`],
        ["Channels", w.channels.join(" ")],
        ["Idle", w.idle !== null && idle(w.idle)],
        ["Signed on", w.signon !== null && new Date(w.signon * 1000).toLocaleString()],
        ["Away", w.away && <Formatted text={w.away} />],
        ["Operator", w.operator],
        ["Certificate", w.certfp && <code className="break-all">{w.certfp}</code>],
      ]
    : [];

  return (
    <Dialog.Root open={nick !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog size="base" className="p-6">
        <div className="flex items-center gap-3">
          <Avatar nick={w?.nick ?? nick ?? ""} size="base" />
          <div className="min-w-0 flex-1">
            <Dialog.Title className="truncate text-lg font-semibold">{w?.nick ?? nick}</Dialog.Title>
            <Dialog.Description className="text-sm text-kumo-subtle">{w?.error || (w?.done ? (w.away ? "Away" : "Online") : "Looking up…")}</Dialog.Description>
          </div>
          {w?.secure && <Badge variant="green">Secure</Badge>}
          {!w?.done && <Loader size="sm" />}
        </div>
        {rows.length > 0 && !w?.error && (
          <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2 text-sm">
            {rows.flatMap(([label, value]) =>
              value ? [<dt key={`${label}-t`} className="text-kumo-subtle">{label}</dt>, <dd key={`${label}-d`} className="min-w-0 break-words">{value}</dd>] : [],
            )}
          </dl>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {nick !== null && !w?.error && (
            <Button variant="primary" icon={ChatCircleIcon} onClick={() => onQuery(w?.nick ?? nick)}>
              Message
            </Button>
          )}
        </div>
      </Dialog>
    </Dialog.Root>
  );
}
