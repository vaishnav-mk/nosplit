import { defined } from "@nosplit/protocol";

const CAPACITY = 1024;

// Bounded set of event ids: a QUIT or NICK seen from several shared channels renders once.
export class Dedupe {
  readonly #seen = new Set<string>();

  constructor(readonly capacity = CAPACITY) {}

  // True the first time an id is offered.
  first(id: string): boolean {
    if (this.#seen.has(id)) return false;

    this.#seen.add(id);

    if (this.#seen.size > this.capacity) this.#seen.delete(defined(this.#seen.values().next().value, "a set past capacity has an oldest id"));

    return true;
  }
}
