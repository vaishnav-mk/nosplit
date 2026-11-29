import { useState, type FormEvent } from "react";
import { Button, Dialog, Input } from "@cloudflare/kumo";
import type { IrcClient } from "../../irc/client/client.ts";

interface JoinDialogProps {
  readonly client: IrcClient;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export function JoinDialog({ client, open, onOpenChange }: JoinDialogProps) {
  const [name, setName] = useState("#");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const channel = name.trim();

    if (channel.replace(/^#/, "") === "") return;
    client.submit(`/join ${channel}`);
    setName("#");
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog size="sm" className="p-6">
        <Dialog.Title className="text-lg font-semibold">Join a channel</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm text-kumo-subtle">The channel is created if nobody is in it yet.</Dialog.Description>
        <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
          <Input label="Channel" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} autoFocus />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Join
            </Button>
          </div>
        </form>
      </Dialog>
    </Dialog.Root>
  );
}
