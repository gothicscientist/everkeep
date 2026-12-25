const MAX_TRACKED = 5_000;

/** Counts recent uses per key (an IP address, an email), in this process only. */
export function createRateLimit(max: number, windowMs: number) {
  const uses = new Map<string, number[]>();
  const recent = (key: string, at: number) =>
    (uses.get(key) ?? []).filter((time) => at - time < windowMs);

  /** False when the key is over its limit. A refused use does not count. */
  return function allow(key: string, at: number): boolean {
    if (uses.size > MAX_TRACKED) {
      for (const known of uses.keys()) {
        const fresh = recent(known, at);
        if (fresh.length === 0) uses.delete(known);
        else uses.set(known, fresh);
      }
    }
    const times = recent(key, at);
    const allowed = times.length < max;
    if (allowed) times.push(at);
    uses.set(key, times);
    return allowed;
  };
}
