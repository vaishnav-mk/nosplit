import { Button, cn, Tooltip } from "@cloudflare/kumo";
import type { Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

const SQUARE = { sm: "size-6.5", base: "size-9", lg: "size-10" };

interface IconButtonProps {
  readonly label: string;
  readonly icon: Icon | ReactNode;
  readonly onClick?: () => void;
  readonly size: keyof typeof SQUARE;
  readonly variant: "primary" | "ghost";
  readonly type?: "submit";
  readonly disabled?: boolean;
  readonly className?: string;
}

/** An icon-only Kumo button with a tooltip that repeats its accessible name. */
export function IconButton({ label, icon, onClick, size, variant, type, disabled, className }: IconButtonProps) {
  const button = (
    <Button
      variant={variant}
      size={size}
      icon={icon}
      aria-label={label}
      onClick={onClick}
      type={type ?? "button"}
      disabled={disabled ?? false}
      className={cn("justify-center p-0", SQUARE[size], className)}
    />
  );

  return <Tooltip content={label} render={button} />;
}
