import { log } from "../../../shared/log.ts";
import { FrameType } from "../../../wire/frames.ts";
import { OpKind, type ChannelOp, type OpReply } from "../../../wire/ops.ts";
import type { LinkHost } from "./links.ts";
import type { Replica } from "./replica.ts";

export interface OpSender {
  op(channel: string, sid: string, op: ChannelOp): Promise<OpReply>;
}

// After a channel link drops: reattach our members so they never left, replaying what they missed. Members whose
// sessions left meanwhile quit instead: their quit ops died with the link, and nobody else will send them.
export function relink(links: OpSender, host: LinkHost, folded: string, replica: Replica): void {
  for (const member of replica.localMembers()) {
    if (!host.has(member.sid)) {
      links.op(folded, member.sid, { kind: OpKind.Quit, id: `quit:${member.sid}`, reason: "Connection closed" }).catch(() => undefined);
      continue;
    }

    links
      .op(folded, member.sid, { kind: OpKind.Attach, user: member.user, seq: replica.seq })
      .then((reply) => {
        for (const item of reply.ok ? reply.replay : []) host.deliver([member.sid], { t: FrameType.Event, channel: replica.name, seq: item.seq, event: item.event });
      })
      .catch((error: Error) => log("reattach_failed", { relay: host.name, channel: folded, sid: member.sid, error: error.message }));
  }
}

// Local members with no session socket here on two checks in a row: their quit died somewhere (a link dropped
// mid-quit, an overloaded relay restarted). A session between relays redials within seconds, so one miss is spared.
export function sweepOrphans(links: OpSender, host: LinkHost, replicas: Iterable<readonly [string, Replica]>, suspects: ReadonlySet<string>): Set<string> {
  const missing = new Set<string>();

  for (const [folded, replica] of replicas) {
    for (const sid of replica.local) {
      if (host.has(sid)) continue;

      if (suspects.has(sid)) links.op(folded, sid, { kind: OpKind.Quit, id: `quit:${sid}`, reason: "Connection closed" }).catch(() => undefined);
      else missing.add(sid);
    }
  }

  return missing;
}
