// Runs a task after each request, one run at a time, with at most one run waiting. A run reads the state when it
// starts, so every request that piles up behind a slow run is served by the one waiting run.
export class Latest {
  readonly #task: () => Promise<void>;
  #tail: Promise<void> = Promise.resolve();
  #waiting = false;

  constructor(task: () => Promise<void>) {
    this.#task = task;
  }

  request(): Promise<void> {
    if (this.#waiting) return this.#tail;

    this.#waiting = true;

    const start = (): Promise<void> => {
      this.#waiting = false;

      return this.#task();
    };

    this.#tail = this.#tail.then(start, start);

    return this.#tail;
  }
}
