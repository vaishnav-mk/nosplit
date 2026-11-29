import { fold } from "@nosplit/protocol";
import { match } from "ts-pattern";

import { log, type LogFields } from "../../../shared/log.ts";
import { CloseCode, closeQuietly } from "../../../shared/net/close.ts";
import { redial, REQUEST_TIMEOUT_MS } from "../../../shared/net/version.ts";
import { decodeJson, Invalid } from "../../../shared/decode.ts";
import { FrameLabelSchema, FrameType, type FrameLabel, type LinkFrame, type RelayFrame } from "../../../wire/frames.ts";
import { OpKind, type ChannelOp, type OpReply } from "../../../wire/ops.ts";
import { readChannelFrame } from "./frames.ts";
import { relink, sweepOrphans } from "./relink.ts";
import { Replica } from "./replica.ts";

const RELINK_DELAY_MS = 1000;

export type LinkSocket = Pick<WebSocket, "accept" | "send" | "close" | "addEventListener">;

export interface LinkHost {
  readonly name: string;
  // An unaccepted WebSocket to the channel object named `folded`.
  open(folded: string): Promise<LinkSocket>;
  deliver(sids: Iterable<string>, frame: RelayFrame): void;
  // The session is still connected here.
  has(sid: string): boolean;
}

interface Pending {
  resolve(reply: OpReply): void;
  reject(error: Error): void;
}

interface ChannelLink {
  readonly ready: Promise<LinkSocket>;
  replica: Replica | null;
  readonly pending: Map<number, Pending>;
}

// One WebSocket per linked channel. Ops go out on it; events and op replies come back on it, in order.
export class ChannelLinks {
  readonly #host: LinkHost;
  readonly #links = new Map<string, ChannelLink>();
  #suspects: ReadonlySet<string> = new Set();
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

  // From the relay's alarm: quit members whose sessions are gone (relink.ts).
  sweep(): void {
    this.#suspects = sweepOrphans(this, this.#host, this.#links.entries().flatMap(([folded, link]) => (link.replica === null ? [] : [[folded, link.replica] as const])), this.#suspects);
  }

  async op(channel: string, sid: string, op: ChannelOp, names = true): Promise<OpReply> {
    const link = this.#ensure(fold(channel));
    const ws = await link.ready;

    this.#id += 1;

    const frame: LinkFrame = { t: FrameType.Op, id: this.#id, sid, op };

    const reply = await new Promise<OpReply>((resolve, reject) => {
      // A channel on old code throws on an op kind it doesn't know and never replies.
      const timer = setTimeout(() => link.pending.get(frame.id)?.reject(new Error(`channel ${channel} op ${op.kind} timed out`)), REQUEST_TIMEOUT_MS);

      const settled = <T>(settle: (value: T) => void) => (value: T): void => {
        clearTimeout(timer);
        link.pending.delete(frame.id);
        settle(value);
      };

      link.pending.set(frame.id, { resolve: settled(resolve), reject: settled(reject) });
      ws.send(JSON.stringify(frame));
    });

    if (reply.ok && op.kind === OpKind.Attach) link.replica?.adopt(sid);

    // The join's events came first on this link, so the replica already shows the new member.
    if (reply.ok && op.kind === OpKind.Join) return { ...reply, view: link.replica?.view(sid, names) };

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

  async #connect(folded: string, pending: Map<number, Pending>): Promise<LinkSocket> {
    const ws = await redial(() => this.#host.open(folded));

    ws.addEventListener("message", (message) => {
      const fields = { relay: this.#host.name, channel: folded };
      const frame = decodeJson(FrameLabelSchema, message.data, Invalid.Frame, fields);
      const link = this.#links.get(folded);

      if (link === undefined || frame === null) return;

      try {
        this.#onFrame(link, frame, fields);
      } catch (error) {
        // A broken invariant: logged, the link stays up.
        log("link_frame_failed", { ...fields, frame: frame.t, error: String(error) });
      }

      // After the op's continuation (attach adopts its member there): an idle link keeps this relay awake for nothing.
      setTimeout(() => {
        if (link.replica?.local.size === 0 && link.pending.size === 0 && this.#links.get(folded) === link) {
          this.#links.delete(folded);
          closeQuietly(ws, CloseCode.Normal, "no members on this relay");
        }
      }, 0);
    });
    ws.addEventListener("close", (event) => {
      closeQuietly(ws, event.code);
      this.#onClose(folded, pending);
    });
    ws.accept();

    return ws;
  }

  // A frame this code can't read is dropped; a reply fails its op now rather than at the timeout.
  #onFrame(link: ChannelLink, label: FrameLabel, fields: LogFields): void {
    const frame = readChannelFrame(label, fields);

    if (frame === null) {
      link.pending.get(label.id ?? -1)?.reject(new Error(`unreadable reply from channel ${fields.channel}`));

      return;
    }

    match(frame)
      .with({ t: FrameType.Batch }, ({ frames }) => {
        for (const inner of frames) this.#onFrame(link, inner, fields);
      })
      .with({ t: FrameType.Snapshot }, ({ view }) => {
        link.replica = new Replica(view, this.#host.name);
      })
      .with({ t: FrameType.Reply }, ({ id, reply }) => link.pending.get(id)?.resolve(reply))
      .with({ t: FrameType.Event }, ({ item }) => {
        const { replica } = link;

        if (replica !== null) this.#host.deliver(replica.apply(item), { t: FrameType.Event, channel: replica.name, seq: item.seq, event: item.event });
      })
      .exhaustive();
  }

  // The channel went away (deploy, restart, overload): relink.ts reattaches our members.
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

    setTimeout(() => relink(this, this.#host, folded, replica), RELINK_DELAY_MS);
  }
}
