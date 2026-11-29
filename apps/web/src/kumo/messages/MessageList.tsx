import { memo, useMemo } from "react";
import { cn } from "@cloudflare/kumo";
import { ArrowsLeftRightIcon, ChatTextIcon, InfoIcon, ProhibitIcon, ShieldIcon, SignInIcon, SignOutIcon, UsersIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { HistoryStatus, LineKind, WindowKind, type IrcWindow } from "../../irc/state/types.ts";
import { Formatted } from "../../ui/Formatted.tsx";
import { hhmm } from "../../ui/format.ts";
import { useLogScroll } from "../../ui/hooks.ts";
import { MessageGroup } from "./MessageGroup.tsx";
import { PresenceRow } from "./PresenceRow.tsx";
import { BlockKind, toBlocks, type Block, type EventLine } from "./blocks.ts";
import { eventText } from "./eventText.ts";

const ICONS = {
  join: SignInIcon,
  part: SignOutIcon,
  quit: SignOutIcon,
  kick: ProhibitIcon,
  nick: ArrowsLeftRightIcon,
  topic: ChatTextIcon,
  mode: ShieldIcon,
  names: UsersIcon,
  error: WarningCircleIcon,
  info: InfoIcon,
};

interface EventRowProps {
  readonly line: EventLine;
  /** Server output (MOTD art, numerics) reads best in monospace without per-line icons. */
  readonly server: boolean;
}

const EventRow = memo(function EventRow({ line, server }: EventRowProps) {
  if (line.kind === LineKind.Info && server) {
    return <p className="px-4 py-px pl-16 font-mono text-xs break-words whitespace-pre-wrap text-kumo-subtle"><Formatted text={line.text} /></p>;
  }

  const Icon = ICONS[line.kind];

  return (
    <p className={cn("flex items-start gap-3 px-4 py-0.5 text-sm", line.kind === LineKind.Error ? "text-kumo-danger" : "text-kumo-subtle")}>
      <span className="flex w-9 shrink-0 justify-center pt-0.5" aria-hidden="true">
        <Icon size={16} />
      </span>
      <span className="min-w-0 flex-1 break-words whitespace-pre-line">
        <Formatted text={eventText(line)} />
      </span>
      <time className="shrink-0 text-xs">{hhmm(line.time)}</time>
    </p>
  );
});

interface MessageListProps {
  readonly window: IrcWindow;
  readonly onTop: () => void;
}

interface BlockViewProps {
  readonly block: Block;
  readonly status: boolean;
}

function BlockView({ block, status }: BlockViewProps) {
  if (block.kind === BlockKind.Group) return <MessageGroup nick={block.nick} lines={block.lines} />;

  return block.kind === BlockKind.Presence ? <PresenceRow lines={block.lines} /> : <EventRow line={block.line} server={status} />;
}

export function MessageList({ window: w, onTop }: MessageListProps) {
  // The member list already shows who's here, so NAMES replies only show outside joined channels.
  const blocks = useMemo(() => toBlocks(w.joined ? w.lines.filter((l) => l.kind !== LineKind.Names) : w.lines), [w.joined, w.lines]);
  const ref = useLogScroll({ key: w.id, count: w.lines.length, first: w.lines[0]?.id ?? 0, onTop });

  return (
    <div ref={ref} role="log" aria-label={`Messages in ${w.name}`} className="min-h-0 flex-1 overflow-y-auto pt-2 pb-3 [overflow-anchor:none]">
      {w.history === HistoryStatus.Loading && <p className="py-2 text-center text-xs text-kumo-subtle">Loading earlier messages</p>}
      {blocks.map((block) => (
        <BlockView key={block.id} block={block} status={w.kind === WindowKind.Status} />
      ))}
    </div>
  );
}
