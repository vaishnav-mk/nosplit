import { useState } from "react";
import { DropdownMenu } from "@cloudflare/kumo";
import { ChatCircleIcon, GavelIcon, IdentificationCardIcon, MicrophoneIcon, MicrophoneSlashIcon, ProhibitIcon, ShieldCheckIcon, ShieldSlashIcon, type Icon } from "@phosphor-icons/react";
import { MemberAction } from "../../irc/state/actions.ts";
import type { Member } from "../../irc/state/types.ts";
import { Avatar } from "../parts/Avatar.tsx";

const ACTIONS: Record<MemberAction, readonly [string, Icon]> = {
  [MemberAction.Op]: ["Give op", ShieldCheckIcon],
  [MemberAction.Deop]: ["Take op", ShieldSlashIcon],
  [MemberAction.Voice]: ["Give voice", MicrophoneIcon],
  [MemberAction.Devoice]: ["Take voice", MicrophoneSlashIcon],
  [MemberAction.Kick]: ["Kick…", GavelIcon],
  [MemberAction.Ban]: ["Ban", ProhibitIcon],
};

interface MemberRowProps {
  readonly member: Member;
  /** Moderation actions on offer; empty unless we're an op. */
  readonly actions: readonly MemberAction[];
  readonly onWhois: () => void;
  readonly onQuery: () => void;
  readonly onAction: (action: MemberAction) => void;
}

/** One member: click or right-click opens its menu. */
export function MemberRow({ member: m, actions, onWhois, onQuery, onAction }: MemberRowProps) {
  const [open, setOpen] = useState(false);

  const trigger = (
    <button
      type="button"
      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-kumo-tint focus-visible:ring-2 focus-visible:ring-kumo-focus focus-visible:outline-none data-[popup-open]:bg-kumo-tint"
      title={m.userhost ? `${m.nick}!${m.userhost}` : m.nick}
      onContextMenu={(e) => {
        e.preventDefault();
        setOpen(true);
      }}
    />
  );

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger render={trigger} aria-label={`${m.nick}${m.away ? ", away" : ""}: actions`}>
        <Avatar nick={m.nick} size="sm" />
        <span className={m.away ? "truncate text-kumo-subtle" : "truncate"}>{m.nick}</span>
        {m.away && <span className="ml-auto text-xs text-kumo-subtle">Away</span>}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start" className="min-w-52">
        <DropdownMenu.Group>
          <DropdownMenu.Label className="flex flex-col">
            <span className="font-medium text-kumo-default">{m.nick}</span>
            {m.userhost && <span className="truncate text-xs font-normal text-kumo-subtle">{m.userhost}</span>}
          </DropdownMenu.Label>
          <DropdownMenu.Item icon={IdentificationCardIcon} onClick={onWhois}>
            Whois
          </DropdownMenu.Item>
          <DropdownMenu.Item icon={ChatCircleIcon} onClick={onQuery}>
            Message
          </DropdownMenu.Item>
        </DropdownMenu.Group>
        {actions.length > 0 && <DropdownMenu.Separator />}
        {actions.map((action) => {
          const [label, icon] = ACTIONS[action];

          return (
            <DropdownMenu.Item key={action} icon={icon} variant={action === MemberAction.Kick || action === MemberAction.Ban ? "danger" : "default"} onClick={() => onAction(action)}>
              {label}
            </DropdownMenu.Item>
          );
        })}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}
