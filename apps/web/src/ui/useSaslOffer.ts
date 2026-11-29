import { useEffect, useState } from "react";
import { parse } from "@nosplit/protocol";
import { capList, CapSubcommand, offersPlain } from "../irc/negotiation/caps.ts";

interface Offer {
  readonly url: string;
  readonly plain: boolean;
}

/**
 * Whether the server at `url` offers SASL PLAIN, so the connect form can ask for an account.
 * Probes with an unregistered CAP LS and hangs up; debounced while the address is being typed.
 */
export function useSaslOffer(url: string): boolean {
  const [offer, setOffer] = useState<Offer>({ url: "", plain: false });

  useEffect(() => {
    let socket: WebSocket | null = null;
    const offered: string[] = [];

    const timer = setTimeout(() => {
      try {
        socket = new WebSocket(url, ["text.ircv3.net"]);
      } catch {
        return;
      }

      const probe = socket;
      probe.binaryType = "arraybuffer";
      probe.onopen = () => probe.send("CAP LS 302");
      probe.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
        const text = event.data instanceof ArrayBuffer ? new TextDecoder().decode(event.data) : event.data;

        for (const msg of text.split(/\r?\n/).map(parse)) {
          if (msg?.command !== "CAP" || msg.params[1] !== CapSubcommand.Ls) continue;
          const { more, caps } = capList(msg);
          offered.push(...caps);

          if (more) continue;
          setOffer({ url, plain: offersPlain(offered) });
          probe.send("QUIT");
          probe.close();
        }
      };
    }, 400);

    return () => {
      clearTimeout(timer);
      socket?.close();
    };
  }, [url]);

  return offer.url === url && offer.plain;
}
