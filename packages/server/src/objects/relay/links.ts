import { fold } from "@nosplit/protocol";

import { closeQuietly } from "../../shared/close.ts";
import { log } from "../../shared/log.ts";
import { redial, REQUEST_TIMEOUT_MS } from "../../shared/version.ts";
import type { ChannelFrame, LinkFrame, RelayFrame } from "../../wire/frames.ts";
import type { ChannelOp, OpReply } from "../../wire/ops.ts";
import { Replica } from "./replica.ts";

const RELINK_DELAY_MS = 1000;
const decoder = new TextDecoder();

export interface LinkHost {
  readonly name: string;
  // An unaccepted WebSocket to the channel object named `folded`.
  open(folded: string): Promise<WebSocket>;
  deliver(sids: Iterable<string>, frame: RelayFrame): void;
}

interface Pending {
  resolve(reply: OpReply): void;
  reject(error: Error): void;
}

interface ChannelLink {
  readonly ready: Promise<WebSocket>;
  replica: Replica | null;
  readonly pending: Map<number, Pending>;
}

// One WebSocket per linked channel. Ops go out on it; events and op replies come back on it, in order.
export class ChannelLinks {
  readonly #host: LinkHost;
  readonly #links = new Map<string, ChannelLink>();
  #id = 0;

  constructor(host: LinkHost) {
    this.#host = host;
  }

  replica(name: string): Replica | null {
    return this.#links.get(fold(name))?.replica ?? null;
  }

  channelsOf(sid: string): readonly string[] {
    return this.#links
      .entries()
      .filter(([, link]) => link.replica?.local.has(sid) === true)
      .map(([folded]) => folded)
      .toArray();
  }

  get size(): number {
    return this.#links.size;
  }

  async op(channel: string, sid: string, op: ChannelOp): Promise<OpReply> {
    const link = this.#ensure(fold(channel));
    const ws = await link.ready;

    this.#id += 1;

    const frame: LinkFrame = { t: "op", id: this.#id, sid, op };

    const reply = await new Promise<OpReply>((resolve, reject) => {
      // A channel on old code throws on an op kind it doesn't know and never replies.
      const timer = setTimeout(() => {
        link.pending.delete(frame.id);
        reject(new Error(`channel ${channel} op ${op.kind} timed out`));
      }, REQUEST_TIMEOUT_MS);

      link.pending.set(frame.id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      ws.send(JSON.stringify(frame));
    });

    if (reply.ok && op.kind === "attach") link.replica?.adopt(sid);

    // The join's events came first on this link, so the replica already shows the new member.
    if (reply.ok && op.kind === "join") return { ...reply, view: link.replica?.view() };

    return reply;
  }

  #ensure(folded: string): ChannelLink {
    const existing = this.#links.get(folded);

    if (existing !== undefined) return existing;

    const pending = new Map<number, Pending>();
    const link: ChannelLink = { ready: this.#connect(folded, pending), replica: null, pending };

    this.#links.set(folded, link);
    link.ready.catch((error: Error) => {
      log("link_failed", { relay: this.#host.name, channel: folded, error: error.message });

      if (this.#links.get(folded) === link) this.#links.delete(folded);
    });

    return link;
  }

  async #connect(folded: string, pending: Map<number, Pending>): Promise<WebSocket> {
    const ws = await redial(() => this.#host.open(folded));

    ws.addEventListener("message", (message) => {
      const frame: ChannelFrame = JSON.parse(message.data instanceof ArrayBuffer ? decoder.decode(message.data) : message.data);
      const link = this.#links.get(folded);

      if (link !== undefined) this.#onFrame(link, frame);
    });
    ws.addEventListener("close", (event) => {
      closeQuietly(ws, event.code);
      this.#onClose(folded, pending);
    });
    ws.accept();

    return ws;
  }

  #onFrame(link: ChannelLink, frame: ChannelFrame): void {
    if (frame.t === "snapshot") {
      link.replica = new Replica(frame.view, this.#host.name);

      return;
    }

    if (frame.t === "reply") {
      link.pending.get(frame.id)?.resolve(frame.reply);
      link.pending.delete(frame.id);

      return;
    }

    const { replica } = link;

    if (replica === null) return;

    const targets = replica.apply(frame.item);

    this.#host.deliver(targets, { t: "event", channel: replica.name, seq: frame.item.seq, event: frame.item.event });
  }

  // The channel went away (deploy, restart): relink and reattach our members so they never left.
  #onClose(folded: string, pending: Map<number, Pending>): void {
    const link = this.#links.get(folded);

    for (const waiting of pending.values()) waiting.reject(new Error(`channel link ${folded} closed`));

    pending.clear();

    if (link?.pending !== pending) return;

    this.#links.delete(folded);

    const replica = link.replica;
    const members = replica?.localMembers() ?? [];

    log("channel_link_closed", { relay: this.#host.name, channel: folded, members: members.length });

    if (replica === null || members.length === 0) return;

    setTimeout(() => {
      for (const member of members) {
        this.op(folded, member.sid, { kind: "attach", user: member.user, seq: replica.seq })
          .then((reply) => {
            if (!reply.ok) return;

            for (const item of reply.replay) {
              this.#host.deliver([member.sid], { t: "event", channel: replica.name, seq: item.seq, event: item.event });
            }
          })
          .catch((error: Error) => log("reattach_failed", { relay: this.#host.name, channel: folded, sid: member.sid, error: error.message }));
      }
    }, RELINK_DELAY_MS);
  }
}
