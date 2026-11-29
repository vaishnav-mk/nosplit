import { log } from "../../shared/log.ts";
import { redial } from "../../shared/net/version.ts";
import { RequestKind, type ReplyOf, type RequestOf } from "../../wire/frames.ts";
import { Step, type SessionState } from "../core/state.ts";
import type { Connector, EventFrame, Link } from "./link.ts";

const QUIT_TIMEOUT_MS = 2000;
const RELINK_DELAY_MS = 1000;

// Requests that are safe to send twice: a claim by the same session, the registered flag, a count. Registration rides
// on them, and a relay that restarts mid-request (every deploy) must not leave the client stuck unregistered.
const RETRIED: ReadonlySet<RequestKind> = new Set([RequestKind.Nick, RequestKind.Registered, RequestKind.Lusers]);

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
    try {
      return await this.#send(kind, body);
    } catch (error) {
      if (!RETRIED.has(kind) || this.#state.step === Step.Closing) throw error;

      log("request_retry", { sid: this.#state.sid, kind, error: String(error) });

      return this.#send(kind, body);
    }
  }

  async #send<K extends RequestKind>(kind: K, body: RequestOf<K>): Promise<ReplyOf<K>> {
    this.#link ??= this.#open();

    const link = await this.#link;

    return link.request(kind, body);
  }

  async #open(): Promise<Link> {
    const { sid } = this.#state;

    try {
      const link = await redial(() => this.#connect({ event: this.#onEvent, closed: () => this.#closed() }));

      const { user, channels, registered, monitor } = this.#state;

      // The relay already knows the sid from the dial; hello only matters with a nick or channels to reattach.
      if (this.#placed) await link.request(RequestKind.Hello, { sid, user, channels: [...channels.values()], registered, monitor: [...monitor.values()] });

      return link;
    } catch (error) {
      log("link_failed", { sid, error: String(error) });
      this.#link = null;
      throw error;
    }
  }

  #closed(): void {
    this.#link = null;

    if (this.#state.step === Step.Closing) return;

    log("link_closed", { sid: this.#state.sid, channels: this.#state.channels.size });

    // Reattach right away when there is a nick or channels to keep: until then the relay doesn't have this session,
    // and Directory's sweep would take it for a ghost. Otherwise the next request reconnects.
    if (this.#placed) {
      setTimeout(() => {
        this.#link ??= this.#open();
        this.#link.catch(() => undefined);
      }, RELINK_DELAY_MS);
    }
  }

  get #placed(): boolean {
    return this.#state.user !== null || this.#state.channels.size > 0;
  }

  // Tells the relay we're leaving, if we ever spoke to it, then drops the link.
  async quit(reason: string): Promise<void> {
    const pending = this.#link;

    if (pending === null) return;

    try {
      const link = await pending;
      const timeout = new Promise((resolve) => setTimeout(resolve, QUIT_TIMEOUT_MS));

      await Promise.race([link.request(RequestKind.Quit, { reason }), timeout]);
      link.close();
    } catch (error) {
      log("quit_failed", { sid: this.#state.sid, error: String(error) });
    }
  }
}
