import { DurableObject } from "cloudflare:workers";

import { log } from "../../shared/log.ts";
import type { NickOwner } from "../../wire/frames.ts";

const OWNER = "owner";

// The owner of one nick (named by the folded nick): claim, release, and where to deliver DMs.
export class Nick extends DurableObject<Env> {
  owner(): NickOwner | null {
    return this.ctx.storage.kv.get<NickOwner>(OWNER) ?? null;
  }

  async claim(claimant: NickOwner): Promise<boolean> {
    const current = this.owner();

    if (current === null || current.sid === claimant.sid) {
      this.ctx.storage.kv.put(OWNER, claimant);

      return true;
    }

    // An owner whose relay no longer has its session (relay restart, lost quit) gives the nick up.
    const alive = await this.env.RELAY.getByName(current.relay)
      .has(current.sid)
      .catch(() => false);

    if (alive) return false;

    const latest = this.owner();

    if (latest !== null && latest.sid !== current.sid && latest.sid !== claimant.sid) return false;

    log("nick_reclaimed", { sid: claimant.sid, nick: claimant.user.nick, stale: current.sid });
    this.ctx.storage.kv.put(OWNER, claimant);

    return true;
  }

  release(sid: string): void {
    if (this.owner()?.sid === sid) this.ctx.storage.kv.delete(OWNER);
  }
}
