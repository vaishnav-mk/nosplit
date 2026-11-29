import { log } from "../shared/log.ts";
import { redial } from "../shared/version.ts";
import type { ReplyOf, RequestKind, RequestOf } from "../wire/frames.ts";
import type { Connector, EventFrame, Link } from "./link.ts";
import type { SessionState } from "./state.ts";

const QUIT_TIMEOUT_MS = 2000;
const RELINK_DELAY_MS = 1000;

// Keeps the session's one link to its relay: opens it on first use, says hello, reattaches after a relay restart.
export class Uplink {
  readonly #connect: Connector;
  readonly #state: SessionState;
  readonly #onEvent: (frame: EventFrame) => void;
  #link: Promise<Link> | null = null;

  constructor(connect: Connector, state: SessionState, onEvent: (frame: EventFrame) => void) {
    this.#connect = connect;
    this.#state = state;
    this.#onEvent = onEvent;
    // Dial while the client is still negotiating CAP, so registration's first request finds the link open.
    this.#link = this.#open();
    this.#link.catch(() => undefined);
  }

  async request<K extends RequestKind>(kind: K, body: RequestOf<K>): Promise<ReplyOf<K>> {
    this.#link ??= this.#open();

    const link = await this.#link;

    return link.request(kind, body);
  }

  async #open(): Promise<Link> {
    const { sid } = this.#state;

    try {
      const link = await redial(() => this.#connect({ event: this.#onEvent, closed: () => this.#closed() }));

      const { user, channels } = this.#state;

      // The relay already knows the sid from the dial; hello only matters with a nick or channels to reattach.
      if (user !== null || channels.size > 0) await link.request("hello", { sid, user, channels: [...channels.values()] });

      return link;
    } catch (error) {
      log("link_failed", { sid, error: String(error) });
      this.#link = null;
      throw error;
    }
  }

  #closed(): void {
    this.#link = null;

    if (this.#state.step === "closing") return;

    log("link_closed", { sid: this.#state.sid, channels: this.#state.channels.size });

    // Reattach right away when there are channels to keep; otherwise the next request reconnects.
    if (this.#state.channels.size > 0) {
      setTimeout(() => {
        this.#link ??= this.#open();
        this.#link.catch(() => undefined);
      }, RELINK_DELAY_MS);
    }
  }

  // Tells the relay we're leaving, if we ever spoke to it, then drops the link.
  async quit(reason: string): Promise<void> {
    const pending = this.#link;

    if (pending === null) return;

    try {
      const link = await pending;
      const timeout = new Promise((resolve) => setTimeout(resolve, QUIT_TIMEOUT_MS));

      await Promise.race([link.request("quit", { reason }), timeout]);
      link.close();
    } catch (error) {
      log("quit_failed", { sid: this.#state.sid, error: String(error) });
    }
  }
}
