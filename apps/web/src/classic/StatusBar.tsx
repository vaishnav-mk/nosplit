import { defined } from "@nosplit/protocol";
import type { ReactNode } from "react";
import type { IrcClient } from "../irc/client/client.ts";
import { activeWindow, idOf } from "../irc/state/state.ts";
import { Status, WindowKind, type Activity, type ClientState } from "../irc/state/types.ts";
import { hhmm } from "../ui/format.ts";
import { useNow } from "../ui/hooks.ts";

interface ItemProps {
  readonly children: ReactNode;
}

/** irssi's `sb`: " [item]" with cyan brackets. */
export function Item({ children }: ItemProps) {
  return (
    <>
      {" "}
      <span className="text-term-cyan">[</span>
      {children}
      <span className="text-term-cyan">]</span>
    </>
  );
}

interface ModeProps {
  readonly modes: string;
}

const Mode = ({ modes }: ModeProps) =>
  modes === "" ? null : (
    <>
      (<span className="text-term-cyan">+</span>
      {modes})
    </>
  );

const ACT = { 0: "", 1: "text-term-cyan", 2: "text-term-white", 3: "text-term-magenta" } satisfies Record<Activity, string>;

interface StatusBarProps {
  readonly client: IrcClient;
  readonly state: ClientState;
}

export function StatusBar({ client, state }: StatusBarProps) {
  const now = useNow(10_000);
  const w = activeWindow(state);
  const number = state.windows.indexOf(w) + 1;
  const prefix = w.members.get(idOf(state, state.nick))?.prefixes.charAt(0) ?? "";
  const next = defined(state.windows[number % state.windows.length], "the active window is one of the windows");
  const active = state.windows.flatMap((win, i) => (win.activity > 0 ? [{ win, n: i + 1 }] : []));

  return (
    <div className="h-[1.3em] shrink-0 overflow-hidden bg-term-bar text-ellipsis whitespace-pre text-term-bar-fg">
      <Item>{hhmm(now)}</Item>
      <Item>
        {prefix}
        {state.nick}
        <Mode modes={state.userModes} />
      </Item>
      {state.away && (
        <>
          {" "}(<span className="text-term-bgreen">zZzZ</span>)
        </>
      )}
      <Item>
        <button type="button" className="cursor-pointer" aria-label="Next window" onClick={() => client.activate(next.id)}>
          {number}
          {w.kind === WindowKind.Status ? "" : `:${w.name}`}
          <Mode modes={w.modes} />
        </button>
      </Item>
      {active.length > 0 && (
        <Item>
          Act:{" "}
          {active.map(({ win, n }, i) => (
            <span key={win.id}>
              {i > 0 && <span className="text-term-cyan">,</span>}
              <button
                type="button"
                className={`cursor-pointer ${ACT[win.activity]}`}
                aria-label={`Window ${n}, ${win.name}`}
                onClick={() => client.activate(win.id)}
              >
                {n}
              </button>
            </span>
          ))}
        </Item>
      )}
      {state.status !== Status.Connected && <Item>{state.status === Status.Registering ? "connecting" : state.status}</Item>}
    </div>
  );
}
