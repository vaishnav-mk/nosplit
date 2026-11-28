import { memo, useMemo } from "react";
import { cn } from "@cloudflare/kumo";
import { ArrowsLeftRightIcon, ChatTextIcon, InfoIcon, ProhibitIcon, ShieldIcon, SignInIcon, SignOutIcon, UsersIcon, WarningCircleIcon } from "@phosphor-icons/react";
import type { IrcWindow } from "../irc/types.ts";
import { Formatted } from "../ui/Formatted.tsx";
import { hhmm } from "../ui/format.ts";
import { useStickToBottom } from "../ui/hooks.ts";
import { toBlocks, type Block } from "./blocks.ts";
import { eventText } from "./eventText.ts";
import { MessageGroup } from "./MessageGroup.tsx";

type EventLine = Extract<Block, { kind: "event" }>["line"];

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
  if (line.kind === "info" && server) {
    return <p className="px-4 py-px pl-16 font-mono text-xs break-words whitespace-pre-wrap text-kumo-subtle"><Formatted text={line.text} /></p>;
  }

  const Icon = ICONS[line.kind];

  return (
    <p className={cn("flex items-start gap-3 px-4 py-0.5 text-sm", line.kind === "error" ? "text-kumo-danger" : "text-kumo-subtle")}>
      <span className="flex w-9 shrink-0 justify-center pt-0.5" aria-hidden="true">
        <Icon size={16} />
      </span>
      <span className="min-w-0 flex-1 break-words">
        <Formatted text={eventText(line)} />
      </span>
      <time className="shrink-0 text-xs">{hhmm(line.time)}</time>
    </p>
  );
});

interface MessageListProps {
  readonly window: IrcWindow;
}

export function MessageList({ window: w }: MessageListProps) {
  // The member list already shows who's here, so NAMES replies only show outside joined channels.
  const blocks = useMemo(() => toBlocks(w.joined ? w.lines.filter((l) => l.kind !== "names") : w.lines), [w.joined, w.lines]);
  const ref = useStickToBottom(w.id, w.lines.length);

  return (
    <div ref={ref} role="log" aria-label={`Messages in ${w.name}`} className="min-h-0 flex-1 overflow-y-auto pb-3">
      {blocks.map((block) => (block.kind === "group" ? <MessageGroup key={block.id} nick={block.nick} lines={block.lines} /> : <EventRow key={block.id} line={block.line} server={w.kind === "status"} />))}
    </div>
  );
}
