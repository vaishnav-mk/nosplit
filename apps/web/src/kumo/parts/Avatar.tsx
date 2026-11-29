import { cn } from "@cloudflare/kumo";
import { nickSlot } from "../../ui/format.ts";

const COLOURS = [
  "bg-kumo-badge-blue text-white",
  "bg-kumo-badge-green text-white",
  "bg-kumo-badge-orange text-black",
  "bg-kumo-badge-purple text-white",
  "bg-kumo-badge-red text-white",
  "bg-kumo-badge-teal text-white",
];

interface AvatarProps {
  readonly nick: string;
  readonly size: "sm" | "base";
}

export function Avatar({ nick, size }: AvatarProps) {
  const initial = /[a-z0-9]/i.exec(nick)?.[0] ?? nick.charAt(0);

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold uppercase select-none",
        size === "sm" ? "size-6 text-xs" : "size-9 text-sm",
        COLOURS[nickSlot(nick, COLOURS.length)],
      )}
    >
      {initial}
    </span>
  );
}
