import { useEffect, useState, type FormEvent } from "react";
import { Button, Dialog, Input } from "@cloudflare/kumo";

export interface Prompt {
  readonly title: string;
  readonly description: string;
  readonly label: string;
  readonly initial: string;
  readonly submit: string;
  /** An error to show for the current value, "" when it's fine. */
  readonly check?: (value: string) => string;
  readonly onSubmit: (value: string) => void;
}

interface PromptDialogProps {
  /** null while closed. */
  readonly prompt: Prompt | null;
  readonly onClose: () => void;
}

/** A one-field Kumo dialog: kick reason, new nick, away message, buddy nick. */
export function PromptDialog({ prompt, onClose }: PromptDialogProps) {
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  // The last prompt, so the text stays put while the dialog animates closed.
  const [shown, setShown] = useState<Prompt | null>(null);

  useEffect(() => {
    if (!prompt) return;
    setShown(prompt);
    setValue(prompt.initial);
    setTouched(false);
  }, [prompt]);

  const error = shown?.check?.(value.trim()) ?? "";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);

    if (!prompt || error !== "") return;
    prompt.onSubmit(value.trim());
    onClose();
  };

  return (
    <Dialog.Root open={prompt !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog size="sm" className="p-6">
        <Dialog.Title className="text-lg font-semibold">{shown?.title}</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm text-kumo-subtle">{shown?.description}</Dialog.Description>
        <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
          <Input
            label={shown?.label}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            {...(touched && error !== "" ? { error } : {})}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {shown?.submit}
            </Button>
          </div>
        </form>
      </Dialog>
    </Dialog.Root>
  );
}
