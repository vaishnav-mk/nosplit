import { ERR, isValidNick } from "@nosplit/protocol";

import { isChannel } from "../session/renderers.ts";
import { MAXTARGETS, NICKLEN, REALNAMELEN } from "../shared/limits.ts";
import type { Command } from "./command.ts";

export const commands: readonly Command[] = [
  {
    // https://ircv3.net/specs/extensions/message-tags#the-tagmsg-tag-only-message: client-only tags, no text.
    // Recipients without message-tags never see it (render.ts).
    name: "TAGMSG",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const { state } = ctx;
      const from = state.user;

      if (from === null) return;

      const tags = msg.tags.entries().filter(([key]) => key.startsWith("+")).toArray();
      const command = "TAGMSG";

      for (const target of (msg.params[0] ?? "").split(",").filter((name) => name !== "").slice(0, MAXTARGETS)) {
        if (isChannel(target)) {
          const reply = await ctx.request("op", { channel: target, op: { kind: "message", from, command, text: "", tags } });

          if (!reply.ok) ctx.numeric(reply.numeric, ...reply.params);

          continue;
        }

        const event = { kind: "message", id: crypto.randomUUID(), at: Date.now(), sid: state.sid, from, command, target, text: "", tags } as const;
        const delivered = isValidNick(target, NICKLEN) && (await ctx.request("dm", { to: target, event })).ok;

        if (delivered) ctx.deliver(event);
        else ctx.numeric(ERR.NOSUCHNICK, target, "No such nick/channel");
      }
    },
  },
  {
    // https://ircv3.net/specs/extensions/setname: one id for every channel, so each client renders it once.
    name: "SETNAME",
    min: 1,
    registered: true,
    async handle(ctx, msg) {
      const { state } = ctx;
      const realname = msg.params[0] ?? "";

      if (realname === "" || realname.length > REALNAMELEN) {
        ctx.standard("FAIL", "SETNAME", "INVALID_REALNAME", "Realname is not valid");

        return;
      }

      state.realname = realname;

      const user = state.user;

      if (user === null) return;

      const id = state.nextId("setname");

      await ctx.request("setname", { id, user });
      ctx.deliver({ kind: "setname", id, at: Date.now(), sid: state.sid, from: user });
    },
  },
];
