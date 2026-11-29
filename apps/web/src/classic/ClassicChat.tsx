import { useEffect, useRef } from "react";
import { match } from "ts-pattern";
import { activeWindow } from "../irc/state/state.ts";
import { WindowKind } from "../irc/state/types.ts";
import { Formatted } from "../ui/Formatted.tsx";
import { useLogScroll, useWindowKeys } from "../ui/hooks.ts";
import { decodeFlag, Flag, usePref } from "../ui/prefs.ts";
import type { ChatProps } from "../ui/types.ts";
import { useComposer } from "../ui/useComposer.ts";
import { ClassicLine } from "./ClassicLine.tsx";
import { Nicklist } from "./Nicklist.tsx";
import { StatusBar } from "./StatusBar.tsx";

export const BANNER = "nosplit - IRC on Cloudflare Durable Objects";
const BAR_BUTTON = "cursor-pointer px-[1ch] text-term-bar-fg hover:text-term-white focus-visible:outline focus-visible:outline-term-bcyan";

export function ClassicChat({ client, state, appearance }: ChatProps) {
  const [nicklist, setNicklist] = usePref("nicklist", decodeFlag);
  const input = useRef<HTMLInputElement>(null);
  const w = activeWindow(state);
  const log = useLogScroll({ key: w.id, count: w.lines.length, first: w.lines[0]?.id ?? 0, onTop: () => client.loadOlder(w.id) });

  useWindowKeys(client);

  const composer = useComposer(client, (line) => {
    if (/^\/skin\b/i.test(line)) appearance.toggleSkin();
    else if (/^\/nicklist\b/i.test(line)) setNicklist(nicklist === Flag.On ? Flag.Off : Flag.On);
    else return false;

    return true;
  });

  useEffect(() => input.current?.focus(), [w.id]);

  const topic = match(w.kind)
    .with(WindowKind.Channel, () => w.topic)
    .with(WindowKind.Query, () => w.name)
    .with(WindowKind.Status, () => BANNER)
    .exhaustive();

  const name = w.kind === WindowKind.Status ? "(status)" : w.name;

  return (
    <div
      className="flex h-dvh flex-col bg-term-bg font-term text-[13px] leading-[1.3] text-term-fg [--irc-bg:#000] md:text-sm"
      onMouseUp={() => {
        if (window.getSelection()?.isCollapsed !== false) input.current?.focus();
      }}
    >
      <header className="flex h-[1.3em] shrink-0 bg-term-bar whitespace-pre text-term-bar-fg">
        <h1 className="sr-only">{name}</h1>
        <div className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-pre">
          {" "}
          <Formatted text={topic} />
        </div>
        <button type="button" className={`hidden md:inline ${BAR_BUTTON}`} aria-pressed={nicklist === Flag.On} onClick={() => setNicklist(nicklist === Flag.On ? Flag.Off : Flag.On)}>
          [nicklist]
        </button>
        <button type="button" className={BAR_BUTTON} onClick={appearance.toggleSkin}>
          [kumo skin]
        </button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div ref={log} role="log" aria-label={`Messages in ${name}`} className="min-w-0 flex-1 overflow-y-auto [overflow-anchor:none]">
          {w.lines.map((line) => (
            <ClassicLine key={line.id} line={line} query={w.kind === WindowKind.Query} />
          ))}
        </div>
        {nicklist === Flag.On && w.kind === WindowKind.Channel && <Nicklist window={w} server={state.server} />}
      </div>
      <StatusBar client={client} state={state} />
      <div className="flex shrink-0 items-baseline pb-[env(safe-area-inset-bottom)] whitespace-pre">
        <label htmlFor="classic-input">[{name}] </label>
        <input
          id="classic-input"
          ref={input}
          value={composer.value}
          onChange={(e) => composer.setValue(e.target.value)}
          onKeyDown={composer.onKeyDown}
          className="min-w-0 flex-1 bg-transparent text-base text-term-fg caret-term-fg outline-none md:text-sm"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
        />
      </div>
    </div>
  );
}
