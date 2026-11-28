import type { ReactNode } from "react";
import { hhmm } from "../ui/format.ts";
import { useNow } from "../ui/hooks.ts";
import type { ConnectProps } from "../ui/types.ts";
import { useConnectForm } from "../ui/useConnectForm.ts";
import { BANNER } from "./ClassicChat.tsx";

interface InfoProps {
  readonly children: ReactNode;
  readonly time: number;
}

function Info({ children, time }: InfoProps) {
  return (
    <p className="flex">
      <span className="shrink-0 whitespace-pre">
        {hhmm(time)} <span className="text-term-blue">-</span>!<span className="text-term-blue">-</span>{" "}
      </span>
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

const FIELD = "min-w-0 flex-1 bg-transparent text-base text-term-white caret-term-fg outline-none placeholder:text-term-grey md:text-sm";

export function ClassicConnect({ appearance, onConnect }: ConnectProps) {
  const form = useConnectForm(onConnect);
  const now = useNow(10_000);

  return (
    <div className="flex h-dvh flex-col bg-term-bg font-term text-[13px] leading-[1.3] text-term-fg md:text-sm">
      <header className="flex h-[1.3em] shrink-0 bg-term-bar whitespace-pre text-term-bar-fg">
        <h1 className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-pre"> {BANNER}</h1>
        <button type="button" className="cursor-pointer px-[1ch] hover:text-term-white focus-visible:outline focus-visible:outline-term-bcyan" onClick={appearance.toggleSkin}>
          [kumo skin]
        </button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Info time={now}>
          Welcome to <span className="font-bold">nosplit</span>. Pick a nick and press Enter.
        </Info>
        <Info time={now}>
          The server is optional. Empty means <span className="text-term-cyan">{form.placeholder}</span>
        </Info>
        <form onSubmit={form.submit} className="mt-[1.3em] flex max-w-[60ch] flex-col whitespace-pre" noValidate>
          <div className="flex items-baseline">
            <label htmlFor="classic-nick">[nick]   </label>
            <input id="classic-nick" className={FIELD} value={form.nick} onChange={(e) => form.setNick(e.target.value)} autoComplete="nickname" autoCapitalize="off" spellCheck={false} autoFocus required />
          </div>
          <div className="flex items-baseline">
            <label htmlFor="classic-server">[server] </label>
            <input id="classic-server" className={FIELD} value={form.server} placeholder={form.placeholder} onChange={(e) => form.setServer(e.target.value)} autoComplete="url" autoCapitalize="off" spellCheck={false} inputMode="url" />
          </div>
          <div className="mt-[1.3em]">
            <button type="submit" className="cursor-pointer text-term-bcyan hover:text-term-white focus-visible:outline focus-visible:outline-term-bcyan">
              [ connect ]
            </button>
          </div>
        </form>
        {form.error && (
          <p role="alert" className="mt-[1.3em] text-term-red">
            {hhmm(now)} -!- {form.error}
          </p>
        )}
      </main>
      <div className="h-[1.3em] shrink-0 overflow-hidden bg-term-bar whitespace-pre text-term-bar-fg">
        {" "}
        <span className="text-term-cyan">[</span>
        {hhmm(now)}
        <span className="text-term-cyan">]</span> <span className="text-term-cyan">[</span>(not connected)<span className="text-term-cyan">]</span>
      </div>
    </div>
  );
}
