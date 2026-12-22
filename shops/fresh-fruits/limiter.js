/** Counts calls per minute, in memory only. Enough for a demo limited to one instance. */
export function limiter(now = Date.now) {
  let minute = 0;
  let counts = new Map();
  return (key, limit) => {
    const current = Math.floor(now() / 60000);
    if (current !== minute) { minute = current; counts = new Map(); }
    const n = (counts.get(key) || 0) + 1;
    counts.set(key, n);
    return n > limit;
  };
}
