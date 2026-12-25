/** More keys than this are not remembered: the ones used longest ago go first. */
const MAX_TRACKED = 20_000;

export interface RateLimit {
  /** Counts a use. False when the key is over its limit. A refused use does not count. */
  (key: string, at: number): boolean;
  /** Whether the next use would be refused. */
  reached(key: string, at: number): boolean;
}

/** Counts recent uses per key (an IP address, an email), in this process only. */
export function createRateLimit(max: number, windowMs: number): RateLimit {
  /** Ordered by last use, so what can be forgotten is always at the front. */
  const uses = new Map<string, number[]>();
  const recent = (key: string, at: number) =>
    (uses.get(key) ?? []).filter((time) => at - time < windowMs);

  function allow(key: string, at: number): boolean {
    const times = recent(key, at);
    if (times.length >= max) return false;
    times.push(at);
    uses.delete(key);
    uses.set(key, times);
    for (const [oldest, its] of uses) {
      if (uses.size <= MAX_TRACKED && at - its.at(-1)! < windowMs) break;
      uses.delete(oldest);
    }
    return true;
  }

  return Object.assign(allow, {
    reached: (key: string, at: number) => recent(key, at).length >= max,
  });
}
