import { useRef, useState, type KeyboardEvent } from "react";
import type { IrcClient } from "../irc/client/client.ts";
import { HELP } from "../irc/input/commands.ts";
import { complete, type Completion } from "../irc/input/complete.ts";
import { activeWindow } from "../irc/state/state.ts";

const COMMANDS = HELP.split(" ").slice(1);

export interface Composer {
  readonly value: string;
  readonly setValue: (value: string) => void;
  readonly onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  readonly submit: () => void;
}

/**
 * Input line behaviour shared by both skins: Enter sends, Up/Down walk history, Tab completes nicks,
 * channels and commands. `local` gets first look at each line, for UI commands like /skin.
 */
export function useComposer(client: IrcClient, local: (line: string) => boolean): Composer {
  const [value, setValue] = useState("");
  const history = useRef<string[]>([]);
  const position = useRef(0);
  const completion = useRef<Completion | null>(null);

  const submit = () => {
    if (value.trim() === "") return;
    history.current = [...history.current.slice(-99), value];
    position.current = history.current.length;
    setValue("");

    if (!local(value.trim())) client.submit(value);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;

    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    } else if (e.key === "Tab" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const state = client.store.get();
      const nicks = [...activeWindow(state).members.values()].map((m) => m.nick);
      const channels = state.windows.map((w) => w.name);

      const result = complete({
        value,
        cursor: el.selectionStart ?? value.length,
        candidates: [...nicks, ...channels, ...COMMANDS],
        previous: completion.current,
      });

      completion.current = result;

      if (!result) return;
      setValue(result.value);
      requestAnimationFrame(() => el.setSelectionRange(result.cursor, result.cursor));
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const next = position.current + (e.key === "ArrowUp" ? -1 : 1);

      if (next < 0 || next > history.current.length) return;
      e.preventDefault();
      position.current = next;
      setValue(history.current[next] ?? "");
    }
  };

  return { value, setValue, onKeyDown, submit };
}
