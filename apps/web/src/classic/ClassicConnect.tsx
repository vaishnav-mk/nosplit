import type { ReactNode } from "react";
import { hhmm } from "../ui/format.ts";
import { useNow } from "../ui/hooks.ts";
import { TCP_HOST, TCP_PORT } from "../ui/prefs.ts";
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

interface FieldProps {
  readonly id: string;
  /** The bracketed label, padded so the inputs line up. */
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly autoComplete: string;
  readonly type?: "password";
  readonly placeholder?: string;
  readonly autoFocus?: boolean;
}

function Field({ id, label, value, onChange, autoComplete, type, placeholder, autoFocus }: FieldProps) {
  return (
    <div className="flex items-baseline">
      <label htmlFor={id}>{`[${label}]`.padEnd(11)}</label>
      <input
        id={id}
        type={type ?? "text"}
        className="min-w-0 flex-1 bg-transparent text-base text-term-white caret-term-fg outline-none placeholder:text-term-grey md:text-sm"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        autoCapitalize="off"
        spellCheck={false}
      />
    </div>
  );
}

const Hi = ({ children }: Pick<InfoProps, "children">) => <span className="text-term-bcyan">{children}</span>;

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
          The server is optional. Empty means <Hi>{form.placeholder}</Hi>
        </Info>
        <Info time={now}>
          Desktop clients: <Hi>/connect {TCP_HOST} {TCP_PORT}</Hi> (plain text for now, TLS on the same port is coming)
        </Info>
        <Info time={now}>
          HTTPS only? The WebSocket is <Hi>{form.placeholder}</Hi>
        </Info>
        <form onSubmit={form.submit} className="mt-[1.3em] flex max-w-[72ch] flex-col whitespace-pre" noValidate>
          <Field id="classic-nick" label="nick" value={form.nick} onChange={form.setNick} autoComplete="nickname" autoFocus />
          <Field id="classic-server" label="server" value={form.server} onChange={form.setServer} autoComplete="url" placeholder={form.placeholder} />
          {form.sasl && (
            <>
              <Field id="classic-account" label="account" value={form.account} onChange={form.setAccount} autoComplete="username" placeholder="optional, SASL PLAIN" />
              <Field id="classic-password" label="password" type="password" value={form.password} onChange={form.setPassword} autoComplete="current-password" />
            </>
          )}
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
