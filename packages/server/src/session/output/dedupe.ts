const CAPACITY = 1024;

// Bounded set of event ids: a QUIT or NICK seen from several shared channels renders once.
export class Dedupe {
  readonly #seen = new Set<string>();

  constructor(readonly capacity = CAPACITY) {}

  // True the first time an id is offered.
  first(id: string): boolean {
    if (this.#seen.has(id)) return false;

    this.#seen.add(id);

    if (this.#seen.size > this.capacity) {
      const oldest = this.#seen.values().next();

      if (oldest.done !== true) this.#seen.delete(oldest.value);
    }

    return true;
  }
}
