import { useState } from "react";
import { Input } from "@cloudflare/kumo";
import { PencilSimpleIcon } from "@phosphor-icons/react";
import { line, type IrcClient } from "../../irc/client/client.ts";
import type { IrcWindow } from "../../irc/state/types.ts";
import { Formatted } from "../../ui/Formatted.tsx";
import { IconButton } from "../parts/IconButton.tsx";

interface TopicLineProps {
  readonly client: IrcClient;
  readonly window: IrcWindow;
  /** The header's subtitle: the topic in channels, a description elsewhere. */
  readonly text: string;
  /** Whether we may set the topic (op, or -t). */
  readonly editable: boolean;
}

/** The header's second line; in a channel we may set the topic of, it edits in place (Enter sends TOPIC, Escape cancels). */
export function TopicLine({ client, window: w, text, editable }: TopicLineProps) {
  const [draft, setDraft] = useState<string | null>(null);

  if (draft !== null) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();

          if (draft !== w.topic) client.send(line("TOPIC", w.name, draft));
          setDraft(null);
        }}
      >
        <Input
          size="xs"
          aria-label={`Topic for ${w.name}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setDraft(null)}
          onBlur={() => setDraft(null)}
          className="w-full"
          autoComplete="off"
          autoFocus
        />
      </form>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-1">
      <p className="truncate text-xs text-kumo-subtle" title={text}>
        {text ? <Formatted text={text} /> : "No topic"}
      </p>
      {editable && <IconButton variant="ghost" size="sm" icon={PencilSimpleIcon} label="Edit topic" onClick={() => setDraft(w.topic)} className="shrink-0" />}
    </div>
  );
}
