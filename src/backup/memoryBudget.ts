/**
 * Limits how much video is in memory at once. Work waits its turn, first come first
 * served, so a long recording cannot be overtaken forever by short ones.
 */
export function createMemoryBudget(total: number) {
  let free = total;
  const queue: { bytes: number; start: () => void }[] = [];

  function next(): void {
    while (queue[0] && queue[0].bytes <= free) {
      const { bytes, start } = queue.shift()!;
      free -= bytes;
      start();
    }
  }

  /** Something larger than the whole budget still runs, alone. */
  return async function within<T>(wanted: number, work: () => Promise<T>): Promise<T> {
    const bytes = Math.min(wanted, total);
    await new Promise<void>((start) => {
      queue.push({ bytes, start });
      next();
    });
    try {
      return await work();
    } finally {
      free += bytes;
      next();
    }
  };
}
