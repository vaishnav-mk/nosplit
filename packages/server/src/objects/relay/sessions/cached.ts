import type { Counts, ListEntry } from "../../../wire/frames.ts";

// One load in flight at a time, and its answer reused while fresh. `ttl` decides freshness per answer.
export class Cached<T> {
  readonly #ttl: (value: T) => number;
  #value: { readonly value: T; readonly until: number } | null = null;
  #loading: Promise<T> | null = null;

  constructor(ttl: (value: T) => number) {
    this.#ttl = ttl;
  }

  get(load: () => Promise<T>, now: number): Promise<T> {
    if (this.#value !== null && now < this.#value.until) return Promise.resolve(this.#value.value);

    this.#loading ??= load()
      .then((value) => {
        this.#value = { value, until: Date.now() + this.#ttl(value) };

        return value;
      })
      .finally(() => {
        this.#loading = null;
      });

    return this.#loading;
  }
}

const COUNTS_TTL_MS = 30_000;
const LIST_CACHE_FROM = 100;
const LIST_TTL_MS = 10_000;

// Network counts and LIST, read through this relay's caches.
export class NetworkReads {
  readonly #env: Env;
  readonly #counts = new Cached<Counts>(() => COUNTS_TTL_MS);
  // A small LIST is cheap and tests expect it exact; a big one is the expensive Directory read, and 10 s stale is invisible.
  readonly #list = new Cached<readonly ListEntry[]>((entries) => (entries.length >= LIST_CACHE_FROM ? LIST_TTL_MS : 0));

  constructor(env: Env) {
    this.#env = env;
  }

  counts(): Promise<Counts> {
    return this.#counts.get(async () => {
      const [users, channels] = await Promise.all([this.#env.POOL.getByName("pool").users(), this.#env.DIRECTORY.getByName("directory").count()]);

      return { users, channels };
    }, Date.now());
  }

  list(): Promise<readonly ListEntry[]> {
    return this.#list.get(() => this.#env.DIRECTORY.getByName("directory").list(), Date.now());
  }
}
