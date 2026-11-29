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
