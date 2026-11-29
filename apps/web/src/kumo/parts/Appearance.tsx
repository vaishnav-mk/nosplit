import { MoonIcon, SunIcon, TerminalWindowIcon } from "@phosphor-icons/react";
import { Theme } from "../../ui/prefs.ts";
import type { Appearance } from "../../ui/types.ts";
import { IconButton } from "./IconButton.tsx";

interface AppearanceProps {
  readonly appearance: Appearance;
}

export function ThemeButton({ appearance }: AppearanceProps) {
  const dark = appearance.theme === Theme.Dark;

  return (
    <IconButton
      variant="ghost"
      size="base"
      icon={dark ? SunIcon : MoonIcon}
      label={dark ? "Use light mode" : "Use dark mode"}
      onClick={() => appearance.setTheme(dark ? Theme.Light : Theme.Dark)}
    />
  );
}

export function SkinButton({ appearance }: AppearanceProps) {
  return <IconButton variant="ghost" size="base" icon={TerminalWindowIcon} label="Switch to the classic irssi view" onClick={appearance.toggleSkin} />;
}
