import { Button, Input, LayerCard, Text } from "@cloudflare/kumo";
import type { ConnectProps } from "../ui/types.ts";
import { useConnectForm } from "../ui/useConnectForm.ts";
import { SkinButton, ThemeButton } from "./Appearance.tsx";
import { Logo } from "./Logo.tsx";

export function KumoConnect({ appearance, onConnect }: ConnectProps) {
  const form = useConnectForm(onConnect);

  return (
    <div className="flex min-h-dvh flex-col bg-kumo-canvas text-kumo-default">
      <header className="flex justify-end gap-1 p-3">
        <ThemeButton appearance={appearance} />
        <SkinButton appearance={appearance} />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[8vh] pb-16">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex flex-col items-center gap-3 text-center">
            <Logo size="lg" />
            <Text variant="heading" size="lg" as="h1">
              Connect to nosplit
            </Text>
            <Text variant="secondary">IRC on Cloudflare Durable Objects. One network with no server links, so nothing can split.</Text>
          </div>
          <LayerCard>
            <LayerCard.Primary>
              <form onSubmit={form.submit} className="flex flex-col gap-4" noValidate>
                <Input label="Nickname" value={form.nick} onChange={(e) => form.setNick(e.target.value)} autoComplete="nickname" autoCapitalize="off" spellCheck={false} autoFocus required />
                <Input
                  label="Server"
                  value={form.server}
                  placeholder={form.placeholder}
                  description="Leave empty to use this site's server."
                  onChange={(e) => form.setServer(e.target.value)}
                  autoComplete="url"
                  autoCapitalize="off"
                  spellCheck={false}
                  inputMode="url"
                />
                {form.error && (
                  <Text variant="error" size="sm" role="alert">
                    {form.error}
                  </Text>
                )}
                <Button type="submit" variant="primary" className="w-full justify-center">
                  Connect
                </Button>
              </form>
            </LayerCard.Primary>
          </LayerCard>
        </div>
      </main>
    </div>
  );
}
