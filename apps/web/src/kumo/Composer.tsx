import { useEffect, useRef } from "react";
import { Input } from "@cloudflare/kumo";
import { PaperPlaneRightIcon } from "@phosphor-icons/react";
import type { IrcWindow } from "../irc/types.ts";
import type { Composer as ComposerState } from "../ui/useComposer.ts";
import { IconButton } from "./IconButton.tsx";

interface ComposerProps {
  readonly window: IrcWindow;
  readonly composer: ComposerState;
}

export function Composer({ window: w, composer }: ComposerProps) {
  const input = useRef<HTMLInputElement>(null);
  const label = w.kind === "status" ? "Command" : `Message ${w.name}`;
  const placeholder = w.kind === "status" ? "Type a command, like /join #nosplit" : `Message ${w.name}`;

  useEffect(() => input.current?.focus(), [w.id]);

  return (
    <form
      className="flex shrink-0 gap-2 px-4 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]"
      onSubmit={(e) => {
        e.preventDefault();
        composer.submit();
      }}
    >
      <Input
        ref={input}
        aria-label={label}
        placeholder={placeholder}
        value={composer.value}
        onChange={(e) => composer.setValue(e.target.value)}
        onKeyDown={composer.onKeyDown}
        size="lg"
        className="min-w-0 flex-1 text-base md:text-sm"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="send"
      />
      <IconButton type="submit" variant="primary" size="lg" icon={PaperPlaneRightIcon} label="Send" disabled={composer.value.trim() === ""} />
    </form>
  );
}
