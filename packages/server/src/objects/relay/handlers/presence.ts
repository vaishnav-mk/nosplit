import { ERR } from "@nosplit/protocol";

import type { Hello, NickOwner } from "../../../wire/frames.ts";
import type { ChannelOp, OpKind, OpReply } from "../../../wire/ops.ts";

// Ops that can reach a channel nobody is in: what the empty channel would answer, without creating its object.
// JOIN creates channels; attach, nick, quit, away, account and setname only go to channels the session is in.
const MISSING: Partial<Record<OpKind, readonly [string, string]>> = {
  part: [ERR.NOSUCHCHANNEL, "No such channel"],
  message: [ERR.NOSUCHCHANNEL, "No such channel"],
  topic: [ERR.NOSUCHCHANNEL, "No such channel"],
  mode: [ERR.NOSUCHCHANNEL, "No such channel"],
  kick: [ERR.NOSUCHCHANNEL, "No such channel"],
  invite: [ERR.NOSUCHCHANNEL, "No such channel"],
  history: [ERR.NOTONCHANNEL, "You're not on that channel"],
};

// The reply for `op` on a channel that doesn't exist (named by its folded name, as an empty channel names itself),
// or null when the op must reach the channel object anyway.
export function missingChannel(op: ChannelOp, folded: string): OpReply | null {
  const missing = MISSING[op.kind];

  return missing === undefined ? null : { ok: false, numeric: missing[0], params: [folded, missing[1]] };
}

// What a hello needs from the network to put a reattaching session back where it was.
export interface Republisher {
  readonly relay: string;
  claim(nick: string, owner: NickOwner): Promise<boolean>;
  watch(nick: string, sid: string): Promise<NickOwner | null>;
}

// A session reattaching after a relay restart or deploy: its nick owner learns this relay again and rewrites the
// Directory row (LUSERS, WHO masks), and its MONITOR watches come back, since notices to it while it was away
// dropped them. A claim by the same session is a no-op apart from that.
export async function republish(host: Republisher, sid: string, hello: Hello): Promise<void> {
  const { user, monitor = [] } = hello;

  if (user === null) return;

  const owner: NickOwner = { sid, relay: host.relay, user, since: Date.now(), registered: hello.registered ?? true };

  await Promise.allSettled([host.claim(user.nick, owner), ...monitor.map((nick) => host.watch(nick, sid))]);
}
