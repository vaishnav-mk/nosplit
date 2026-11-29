// `work`'s result, or `late` once `ms` pass first. The work itself keeps running.
export function within<T>(work: Promise<T>, ms: number, late: T): Promise<T> {
  const timeout = Promise.withResolvers<T>();
  const timer = setTimeout(() => timeout.resolve(late), ms);

  return Promise.race([work, timeout.promise]).finally(() => clearTimeout(timer));
}
