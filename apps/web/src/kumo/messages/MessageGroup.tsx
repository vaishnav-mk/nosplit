import { memo } from "react";
import { cn } from "@cloudflare/kumo";
import { defined } from "@nosplit/protocol";
import { LineKind } from "../../irc/state/types.ts";
import { Formatted } from "../../ui/Formatted.tsx";
import { hhmm } from "../../ui/format.ts";
import { Avatar } from "../parts/Avatar.tsx";
import type { Spoken } from "./blocks.ts";

interface MessageGroupProps {
  readonly nick: string;
  readonly lines: readonly Spoken[];
}

export const MessageGroup = memo(function MessageGroup({ nick, lines }: MessageGroupProps) {
  const first = defined(lines[0], "a group starts with a line");

  return (
    <article className="flex gap-3 px-4 pt-3 pb-0.5" aria-label={`${nick} at ${hhmm(first.time)}`}>
      <Avatar nick={nick} size="base" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className={cn("font-semibold", first.self && "text-kumo-link")}>
            {first.prefix && <span className="mr-px text-kumo-subtle">{first.prefix}</span>}
            {nick}
          </span>
          <time className="text-xs text-kumo-subtle" dateTime={new Date(first.time).toISOString()}>
            {hhmm(first.time)}
          </time>
          {first.kind === LineKind.Notice && <span className="text-xs text-kumo-subtle">notice</span>}
        </div>
        {lines.map((line) => (
          <p
            key={line.id}
            title={new Date(line.time).toLocaleString()}
            className={cn(
              "-mx-2 rounded-md px-2 py-px break-words whitespace-pre-wrap",
              line.highlight && line.kind !== LineKind.Notice && "bg-kumo-warning-tint",
              line.kind === LineKind.Action && "italic",
            )}
          >
            {line.kind === LineKind.Action && `${nick} `}
            <Formatted text={line.text} />
          </p>
        ))}
      </div>
    </article>
  );
});
