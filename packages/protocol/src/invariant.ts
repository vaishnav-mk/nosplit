// For invariants our own code guarantees. Untrusted input is parsed and rejected, never asserted.
export class InvariantError extends Error {
  override readonly name = "InvariantError";
}

export function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new InvariantError(message);
}

export function defined<T>(value: T | undefined, message: string): T {
  assert(value !== undefined, message);

  return value;
}
