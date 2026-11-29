import { DurableObject } from "cloudflare:workers";
import * as v from "valibot";

import { Invalid, valid } from "../../shared/decode.ts";
import { log } from "../../shared/log.ts";
import { Latest } from "../../shared/net/latest.ts";
import { redial } from "../../shared/net/version.ts";
import { within } from "../../shared/net/within.ts";
import { NickOwnerSchema, WhowasEntrySchema, type NickOwner, type WhowasEntry } from "../../wire/queries.ts";
import { userShard } from "../directory/shards.ts";
import { Watchers } from "./monitor.ts";

const OWNER = "owner";
const WHOWAS = "whowas";

// WHOWAS history kept per nick, newest first.
const WHOWAS_KEEP = 5;

// How long a registered owner's change waits for Directory and MONITOR before answering anyway.
const ANNOUNCE_WAIT_MS = 1500;

// How long a claim waits for a stale owner's relay to say whether it still has the session.
const ALIVE_WAIT_MS = 2000;

export type OwnerChange = Partial<Pick<NickOwner, "user" | "registered">>;

// The owner of one nick (named by the folded nick): claim, release, where to deliver DMs, and WHOWAS history.
// Every owner change is mirrored to Directory, which answers WHO masks and LUSERS.
export class Nick extends DurableObject<Env> {
  readonly #watchers = new Watchers({ storage: this.ctx.storage, relays: this.env.RELAY, nick: this.#name });
  // One Directory write at a time, each sending the owner as it is then, so writes can't land out of order.
  readonly #index = new Latest(() => this.#publish());

  get #name(): string {
    return this.ctx.id.name ?? "";
  }

  // Stored by this or older code. One that fails its schema reads as absent, logged; the next write replaces it.
  owner(): NickOwner | null {
    const stored = this.ctx.storage.kv.get(OWNER);

    return stored !== undefined && valid(NickOwnerSchema, stored, Invalid.Row, { nick: this.#name }) ? stored : null;
  }

  whowas(): readonly WhowasEntry[] {
    const stored = this.ctx.storage.kv.get(WHOWAS);

    return stored !== undefined && valid(v.array(WhowasEntrySchema), stored, Invalid.Row, { nick: this.#name }) ? stored : [];
  }

  async claim(claimant: NickOwner): Promise<boolean> {
    const current = this.owner();

    if (current === null || current.sid === claimant.sid) {
      // Re-claims by the same session (USER filled in the ident, hello after a relay restart) keep its registration and since.
      const registered = claimant.registered === true || current?.registered === true;

      await this.#store({ ...claimant, since: current?.since ?? claimant.since, registered });

      return true;
    }

    // An owner whose relay no longer has its session (relay restart, lost quit) gives the nick up. A relay that
    // can't answer in time counts as not having it, like one that fails.
    if (await this.#alive(current, false)) return false;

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

    const registered = current.registered === true;

    await this.#announce(registered, registered ? this.#watchers.notify(current.user, sid, false) : null);
  }

  // From the Directory sweep: gives the nick up when the owner's relay no longer has `sid`. True when the index row
  // for `sid` can go; a relay that can't answer keeps it for the next sweep.
  async expire(sid: string): Promise<boolean> {
    const current = this.owner();

    if (current?.sid !== sid) return true;

    if (await this.#alive(current, true)) return false;

    log("nick_expired", { sid, nick: current.user.nick, relay: current.relay });
    await this.release(sid);

    return true;
  }

  // MONITOR: starts watching for a relay's session (stops for a null relay); returns the owner while online.
  watch(sid: string, relay: string | null): NickOwner | null {
    if (relay === null) this.#watchers.remove(sid);
    else this.#watchers.add(sid, relay);

    const owner = this.owner();

    return owner?.registered === true ? owner : null;
  }

  #alive(owner: NickOwner, late: boolean): Promise<boolean> {
    const asked = this.env.RELAY.getByName(owner.relay)
      .has(owner.sid)
      .catch(() => false);

    return within(asked, ALIVE_WAIT_MS, late);
  }

  async #store(owner: NickOwner): Promise<void> {
    const was = this.owner();

    this.ctx.storage.kv.put(OWNER, owner);

    const online = owner.registered === true && (was?.registered !== true || was.sid !== owner.sid);

    await this.#announce(owner.registered === true, online ? this.#watchers.notify(owner.user, owner.sid, true) : null);
  }

  // Directory and MONITOR are off the critical path. A registered owner's change waits a bounded time, so LUSERS right
  // after registration counts the user and watchers hear of a nick before its NICK or 001 completes, like one server.
  // Unregistered claims (the NICK before USER) wait for neither.
  async #announce(wait: boolean, notice: Promise<void> | null): Promise<void> {
    const work = Promise.all([this.#index.request(), notice]).then(() => true);

    this.ctx.waitUntil(work);

    if (wait) await within(work, ANNOUNCE_WAIT_MS, false);
  }

  // Directory is an index: a failed write is retried, then logged; it never fails the claim. The nick object is the
  // only writer of its row, so clearing needs no sid.
  async #publish(): Promise<void> {
    const owner = this.owner();
    const shard = this.env.DIRECTORY.getByName(userShard(this.#name));

    await redial(() => (owner === null ? shard.clearUser(this.#name) : shard.putUser(owner))).catch((error: Error) =>
      log("directory_failed", { nick: this.#name, error: String(error) }),
    );
  }
}
