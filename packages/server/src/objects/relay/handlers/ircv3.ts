import type { RequestKind } from "../../../wire/frames.ts";
import { OpKind } from "../../../wire/ops.ts";
import type { Handler } from "./handlers.ts";

// Relay handlers for SETNAME and MONITOR. HANDLERS in handlers.ts points here.

export const setname: Handler<typeof RequestKind.Setname> = async (core, sid, { id, user }) => {
  const ops = core.links.channelsOf(sid).map((channel) => core.links.op(channel, sid, { kind: OpKind.Setname, id, user }));

  await Promise.allSettled([core.nick(user.nick).update(sid, { user }), ...ops]);

  return { ok: true };
};

// Watchers live on the watched nick's object, which tells this relay when the nick comes and goes.
export const monitor: Handler<typeof RequestKind.Monitor> = async (core, sid, { add, remove }) => {
  await Promise.all(remove.map((nick) => core.nick(nick).watch(sid, null)));

  const owners = await Promise.all(add.map((nick) => core.nick(nick).watch(sid, core.name)));

  return { online: owners.flatMap((owner) => (owner === null ? [] : [owner.user])) };
};
