import { XIcon } from "@phosphor-icons/react";
import type { IrcClient } from "../../irc/client/client.ts";
import { actionLine, MemberAction, memberActions } from "../../irc/state/actions.ts";
import { sortMembers } from "../../irc/state/members.ts";
import type { ClientState, IrcWindow, Member, ServerInfo } from "../../irc/state/types.ts";
import { MemberRow } from "../members/MemberRow.tsx";
import { IconButton } from "../parts/IconButton.tsx";
import type { Prompt } from "../parts/PromptDialog.tsx";

interface MemberListProps {
  readonly client: IrcClient;
  readonly state: ClientState;
  readonly window: IrcWindow;
  readonly onClose: () => void;
  readonly onWhois: (nick: string) => void;
  readonly onPrompt: (prompt: Prompt) => void;
}

function groupOf(server: ServerInfo, member: Member): string {
  const first = member.prefixes.charAt(0);
  const op = server.prefixChars.indexOf("@");

  if (first === "") return "Members";

  if (first === "+") return "Voiced";

  return op >= 0 && server.prefixChars.indexOf(first) > op ? "Members" : "Operators";
}

export function MemberList({ client, state, window: w, onClose, onWhois, onPrompt }: MemberListProps) {
  const groups = new Map<string, Member[]>();

  for (const m of sortMembers(state.server, w.members.values())) {
    const name = groupOf(state.server, m);
    groups.set(name, [...(groups.get(name) ?? []), m]);
  }

  return (
    <aside
      aria-label={`Members of ${w.name}`}
      className="fixed inset-y-0 right-0 z-30 flex w-72 max-w-[85vw] flex-col border-l border-kumo-line bg-kumo-base shadow-xl lg:static lg:z-auto lg:w-60 lg:shadow-none"
    >
      <div className="flex h-12 shrink-0 items-center justify-between px-4">
        <span className="text-sm font-medium text-kumo-subtle">{w.members.size} {w.members.size === 1 ? "member" : "members"}</span>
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
                  <MemberRow
                    member={m}
                    actions={memberActions(state, w, m)}
                    onWhois={() => onWhois(m.nick)}
                    onQuery={() => client.submit(`/query ${m.nick}`)}
                    onAction={(action) => {
                      if (action !== MemberAction.Kick) return client.send(actionLine(state, w, m, action, ""));

                      onPrompt({
                        title: `Kick ${m.nick}`,
                        description: `Removes ${m.nick} from ${w.name}. They can join again unless banned.`,
                        label: "Reason (optional)",
                        initial: "",
                        submit: "Kick",
                        onSubmit: (reason) => client.send(actionLine(state, w, m, MemberAction.Kick, reason)),
                      });
                    }}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  );
}
