import { useState } from "react";
import { match } from "ts-pattern";
import { hhmm } from "../ui/format.ts";
import { useNow } from "../ui/hooks.ts";
import { Formatted } from "../ui/Formatted.tsx";
import { decodeText, defaultServerUrl, TCP_HOST, TCP_PORT, usePref } from "../ui/prefs.ts";
import type { ConnectProps } from "../ui/types.ts";
import { BANNER } from "./ClassicChat.tsx";
import { CloudflareLogo } from "./CloudflareLogo.tsx";
import { Offline, offlineCommand } from "./offline.ts";
import { Item } from "./StatusBar.tsx";

interface InfoLine {
  readonly id: number;
  readonly time: number;
  readonly text: string;
  readonly error: boolean;
}

/** irssi before /connect: the status window, a banner line and the prompt. No form, no buttons. */
export function ClassicConnect({ appearance, onConnect }: ConnectProps) {
  const [saved, setSaved] = usePref("nick", decodeText);
  const [nick, setNick] = useState(() => saved || `guest${1000 + Math.floor(Math.random() * 9000)}`);
  const [value, setValue] = useState("");

  const [lines, setLines] = useState<readonly InfoLine[]>(() =>
    [
      "Welcome to \x02nosplit\x02. Pick a nick with \x0311/nick <name>\x03, then type \x0311/connect\x03. \x0311/help\x03 lists the commands.",
      `The server is optional. \x0311/connect\x03 alone means \x0311${defaultServerUrl()}\x03`,
      `Desktop clients: \x0311/connect ${TCP_HOST} ${TCP_PORT}\x03 (plain text, or TLS on the same port with a self-signed certificate for now)`,
      `HTTPS only? The WebSocket is \x0311${defaultServerUrl()}\x03`,
    ].map((text, id) => ({ id, time: Date.now(), text, error: false })),
  );

  const now = useNow(10_000);

  const say = (text: string, error: boolean) => setLines((held) => [...held, { id: held.length, time: Date.now(), text, error }]);

  const run = (line: string) => {
    const result = offlineCommand(line, defaultServerUrl());

    match(result)
      .with({ kind: Offline.Say }, ({ text, error }) => say(text, error))
      .with({ kind: Offline.Nick }, (r) => {
        setNick(r.nick);
        setSaved(r.nick);
        say(`You're now known as ${r.nick}`, false);
      })
      .with({ kind: Offline.Connect }, ({ url }) => onConnect({ nick, url, sasl: null }))
      .with({ kind: Offline.Skin }, () => appearance.toggleSkin())
      .exhaustive();
  };

  return (
    <div className="flex h-dvh flex-col bg-term-bg font-term text-[13px] leading-[1.3] text-term-fg md:text-sm">
      <header className="h-[1.3em] shrink-0 overflow-hidden bg-term-bar text-ellipsis whitespace-pre text-term-bar-fg">
        <h1> {BANNER}</h1>
      </header>
      <main role="log" aria-label="Status window" className="min-h-0 flex-1 overflow-y-auto">
        <CloudflareLogo />
        {lines.map((line) => (
          <p key={line.id} className="flex">
            <span className="shrink-0 whitespace-pre">
              {hhmm(line.time)} <span className="text-term-blue">-</span>!<span className="text-term-blue">-</span>{" "}
            </span>
            <span className={`min-w-0 break-words ${line.error ? "text-term-red" : ""}`}>
              <Formatted text={line.text} />
            </span>
          </p>
        ))}
      </main>
      <div className="h-[1.3em] shrink-0 overflow-hidden bg-term-bar whitespace-pre text-term-bar-fg">
        <Item>{hhmm(now)}</Item>
        <Item>{nick}</Item>
        <Item>1</Item>
      </div>
      <div className="flex shrink-0 items-baseline pb-[env(safe-area-inset-bottom)] whitespace-pre">
        <label htmlFor="classic-input">[(status)] </label>
        <input
          id="classic-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || value.trim() === "") return;
            e.preventDefault();
            setValue("");
            run(value.trim());
          }}
          className="min-w-0 flex-1 bg-transparent text-base text-term-fg caret-term-fg outline-none md:text-sm"
          autoFocus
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
