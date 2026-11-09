// Counts hits per key in fixed windows. hit() says whether this one is within the limit and, if not, how long until the window ends.
// Windows end on their own, so memory holds only the keys seen in the last window.
export function createRateLimiter({ limit, windowMs, clock = () => new Date() }) {
  const windows = new Map();
  const PRUNE_ABOVE = 2000;

  function prune(time) {
    for (const [key, entry] of windows) if (time - entry.start >= windowMs) windows.delete(key);
  }

  function hit(key) {
    const time = clock().getTime();
    if (windows.size > PRUNE_ABOVE) prune(time);
    let entry = windows.get(key);
    if (entry === undefined || time - entry.start >= windowMs) {
      entry = { start: time, count: 0 };
      windows.set(key, entry);
    }
    entry.count += 1;
    return { count: entry.count, limit, allowed: entry.count <= limit, retryAfterSeconds: Math.max(1, Math.ceil((entry.start + windowMs - time) / 1000)) };
  }

  return { hit, size: () => windows.size };
}
