import { sortMembers } from "../irc/state/members.ts";
import type { IrcWindow, ServerInfo } from "../irc/state/types.ts";

interface NicklistProps {
  readonly window: IrcWindow;
  readonly server: ServerInfo;
}

/** nicklist.pl's split: one nick per line, prefix coloured, away nicks dimmed. */
export function Nicklist({ window: w, server }: NicklistProps) {
  const members = sortMembers(server, w.members.values());

  return (
    <aside aria-label={`Users in ${w.name}`} className="hidden w-[20ch] shrink-0 overflow-y-auto border-l border-term-bar px-[1ch] md:block">
      <div className="text-term-grey">{members.length} users</div>
      <ul>
        {members.map((m) => {
          const prefix = m.prefixes.charAt(0);
          const colour = prefix === "+" ? "text-term-yellow" : prefix === "" ? "" : "text-term-bgreen";

          return (
            <li key={m.nick} className={`truncate whitespace-pre ${m.away ? "text-term-grey" : ""}`}>
              <span className={colour}>{prefix || " "}</span>
              {m.nick}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
