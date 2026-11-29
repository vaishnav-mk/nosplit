import { Button, Input, LayerCard, Text, TooltipProvider } from "@cloudflare/kumo";
import "./kumo.css";
import { TCP_HOST, TCP_PORT } from "../ui/prefs.ts";
import type { ConnectProps } from "../ui/types.ts";
import { useConnectForm } from "../ui/useConnectForm.ts";
import { SkinButton, ThemeButton } from "./parts/Appearance.tsx";
import { Logo } from "./parts/Logo.tsx";

const CODE = "block rounded-md border border-kumo-line bg-kumo-base px-2 py-1.5 font-mono text-[0.8125rem] [overflow-wrap:anywhere] text-kumo-default select-all";

export function KumoConnect({ appearance, onConnect }: ConnectProps) {
  const form = useConnectForm(onConnect);

  return (
    <TooltipProvider>
      <div className="flex min-h-dvh flex-col bg-kumo-canvas text-kumo-default">
        <header className="flex justify-end gap-1 p-3">
          <ThemeButton appearance={appearance} />
          <SkinButton appearance={appearance} />
        </header>
        <main className="flex flex-1 items-start justify-center px-4 pt-[6vh] pb-16">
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
                  <Input label="Server" value={form.server} placeholder={form.placeholder} description="Leave empty to use this site's server." onChange={(e) => form.setServer(e.target.value)} autoComplete="url" inputMode="url" autoCapitalize="off" spellCheck={false} />
                  {form.sasl && (
                    <fieldset className="flex flex-col gap-4">
                      <legend className="mb-3 text-sm text-kumo-subtle">Log in with an account (optional, SASL)</legend>
                      <Input label="Account" value={form.account} onChange={(e) => form.setAccount(e.target.value)} autoComplete="username" autoCapitalize="off" spellCheck={false} />
                      <Input label="Password" type="password" value={form.password} onChange={(e) => form.setPassword(e.target.value)} autoComplete="current-password" />
                    </fieldset>
                  )}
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
            <section aria-labelledby="other-clients" className="mt-6 flex flex-col gap-1.5 px-1 text-sm text-kumo-subtle">
              <h2 id="other-clients" className="font-medium text-kumo-default">
                Use your own client
              </h2>
              <p>Desktop clients like irssi, WeeChat or HexChat:</p>
              <code className={CODE}>
                {TCP_HOST} port {TCP_PORT}
              </code>
              <p className="text-xs">Plain text for now. TLS on the same port is coming.</p>
              <p className="mt-2">Only HTTPS gets through? Use the WebSocket:</p>
              <code className={CODE}>{form.placeholder}</code>
            </section>
          </div>
        </main>
      </div>
    </TooltipProvider>
  );
}
