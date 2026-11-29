import { DurableObject } from "cloudflare:workers";

import { log } from "../../shared/log.ts";
import type { NickOwner } from "../../wire/frames.ts";
import type { WhowasEntry } from "../../wire/queries.ts";
import { userShard } from "../directory/shards.ts";
import type { Directory } from "../directory/directory.ts";
import { Watchers } from "./monitor.ts";

const OWNER = "owner";
const WHOWAS = "whowas";

// WHOWAS history kept per nick, newest first.
const WHOWAS_KEEP = 5;

export type OwnerChange = Partial<Pick<NickOwner, "user" | "registered">>;

// The owner of one nick (named by the folded nick): claim, release, where to deliver DMs, and WHOWAS history.
// Every owner change is mirrored to Directory, which answers WHO masks and LUSERS.
export class Nick extends DurableObject<Env> {
  readonly #watchers = new Watchers({ storage: this.ctx.storage, relays: this.env.RELAY, nick: this.ctx.id.name ?? "" });

  owner(): NickOwner | null {
    return this.ctx.storage.kv.get<NickOwner>(OWNER) ?? null;
  }

  whowas(): readonly WhowasEntry[] {
    return this.ctx.storage.kv.get<WhowasEntry[]>(WHOWAS) ?? [];
  }

  async claim(claimant: NickOwner): Promise<boolean> {
    const current = this.owner();

    if (current === null || current.sid === claimant.sid) {
      // Re-claims by the same session (USER filled in the ident) keep its registration and since.
      const registered = claimant.registered === true || current?.registered === true;

      await this.#store({ ...claimant, since: current?.since ?? claimant.since, registered });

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
    await this.#store(claimant);

    return true;
  }

  async update(sid: string, change: OwnerChange): Promise<void> {
    const current = this.owner();

    if (current?.sid === sid) await this.#store({ ...current, ...change });
  }

  async release(sid: string): Promise<void> {
    const current = this.owner();

    if (current?.sid !== sid) return;

    this.ctx.storage.kv.put(WHOWAS, [{ user: current.user, at: Date.now() }, ...this.whowas()].slice(0, WHOWAS_KEEP));
    this.ctx.storage.kv.delete(OWNER);

    if (current.registered === true) await this.#watchers.notify(current.user, sid, false);

    await this.#directory((shard) => shard.dropUser(current.user.nick, sid));
  }

  // MONITOR: starts watching for a relay's session (stops for a null relay); returns the owner while online.
  watch(sid: string, relay: string | null): NickOwner | null {
    if (relay === null) this.#watchers.remove(sid);
    else this.#watchers.add(sid, relay);

    const owner = this.owner();

    return owner?.registered === true ? owner : null;
  }

  async #store(owner: NickOwner): Promise<void> {
    const was = this.owner();

    this.ctx.storage.kv.put(OWNER, owner);

    // Awaited, so watchers hear of a nick before its owner's registration or NICK completes, like a single server.
    if (owner.registered === true && (was?.registered !== true || was.sid !== owner.sid)) await this.#watchers.notify(owner.user, owner.sid, true);

    await this.#directory((shard) => shard.putUser(owner));
  }

  // Directory is an index; a failed update must not fail the claim.
  async #directory(update: (shard: DurableObjectStub<Directory>) => Promise<void>): Promise<void> {
    await update(this.env.DIRECTORY.getByName(userShard(this.ctx.id.name ?? ""))).catch((error: Error) => log("directory_failed", { nick: this.ctx.id.name ?? "", error: String(error) }));
  }
}
