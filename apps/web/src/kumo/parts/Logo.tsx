import { HashIcon } from "@phosphor-icons/react";

interface LogoProps {
  readonly size: "sm" | "lg";
}

export function Logo({ size }: LogoProps) {
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-kumo-brand text-white ${size === "sm" ? "size-7" : "size-11"}`}>
      <HashIcon size={size === "sm" ? 16 : 24} weight="bold" />
    </span>
  );
}
