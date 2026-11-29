import { memo } from "react";
import { CaretRightIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { hhmm } from "../../ui/format.ts";
import type { Presence } from "./blocks.ts";
import { eventText, presenceText } from "./eventText.ts";

interface PresenceRowProps {
  readonly lines: readonly Presence[];
}

/** A run of joins, parts and quits as one line; open it to see each event. */
export const PresenceRow = memo(function PresenceRow({ lines }: PresenceRowProps) {
  const last = lines.at(-1);

  return (
    <details className="group px-4 py-0.5 text-sm text-kumo-subtle">
      <summary className="flex cursor-pointer list-none items-start gap-3 rounded-md hover:text-kumo-default focus-visible:ring-2 focus-visible:ring-kumo-focus focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <span className="flex w-9 shrink-0 justify-center pt-0.5" aria-hidden="true">
          <UsersThreeIcon size={16} />
        </span>
        <span className="min-w-0 flex-1 break-words">
          {presenceText(lines)}
          <CaretRightIcon size={12} aria-hidden="true" className="ml-1 inline align-baseline transition-transform group-open:rotate-90" />
          <span className="sr-only">, {lines.length} events</span>
        </span>
        {last && <time className="shrink-0 text-xs">{hhmm(last.time)}</time>}
      </summary>
      <ul className="mt-0.5 mb-1 pl-12">
        {lines.map((line) => (
          <li key={line.id} className="flex gap-3 py-px">
            <span className="min-w-0 flex-1 break-words">{eventText(line)}</span>
            <time className="shrink-0 text-xs">{hhmm(line.time)}</time>
          </li>
        ))}
      </ul>
    </details>
  );
});
