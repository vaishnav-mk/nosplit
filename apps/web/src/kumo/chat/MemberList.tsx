import { XIcon } from "@phosphor-icons/react";
import type { IrcClient } from "../../irc/client/client.ts";
import { sortMembers } from "../../irc/state/members.ts";
import type { IrcWindow, Member, ServerInfo } from "../../irc/state/types.ts";
import { Avatar } from "../parts/Avatar.tsx";
import { IconButton } from "../parts/IconButton.tsx";

interface MemberListProps {
  readonly client: IrcClient;
  readonly window: IrcWindow;
  readonly server: ServerInfo;
  readonly onClose: () => void;
}

function groupOf(server: ServerInfo, member: Member): string {
  const first = member.prefixes.charAt(0);
  const op = server.prefixChars.indexOf("@");

  if (first === "") return "Members";

  if (first === "+") return "Voiced";

  return op >= 0 && server.prefixChars.indexOf(first) > op ? "Members" : "Operators";
}

export function MemberList({ client, window: w, server, onClose }: MemberListProps) {
  const groups = new Map<string, Member[]>();

  for (const m of sortMembers(server, w.members.values())) {
    const name = groupOf(server, m);
    groups.set(name, [...(groups.get(name) ?? []), m]);
  }

  return (
    <aside
      aria-label={`Members of ${w.name}`}
      className="fixed inset-y-0 right-0 z-30 flex w-72 max-w-[85vw] flex-col border-l border-kumo-line bg-kumo-base shadow-xl lg:static lg:z-auto lg:w-60 lg:shadow-none"
    >
      <div className="flex h-12 shrink-0 items-center justify-between px-4">
        <span className="text-sm font-medium text-kumo-subtle">{w.members.size} members</span>
        <IconButton variant="ghost" size="sm" icon={XIcon} label="Hide members" onClick={onClose} className="lg:hidden" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {[...groups].map(([name, members]) => (
          <section key={name} aria-label={name} className="mb-3">
            <h2 className="px-2 py-1 text-xs font-medium text-kumo-subtle">
              {name} · {members.length}
            </h2>
            <ul>
              {members.map((m) => (
                <li key={m.nick}>
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-kumo-tint focus-visible:ring-2 focus-visible:ring-kumo-focus focus-visible:outline-none"
                    onClick={() => client.submit(`/query ${m.nick}`)}
                    title={`Message ${m.nick}`}
                  >
                    <Avatar nick={m.nick} size="sm" />
                    <span className={m.away ? "truncate text-kumo-subtle" : "truncate"}>{m.nick}</span>
                    {m.away && <span className="ml-auto text-xs text-kumo-subtle">Away</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  );
}
