/** Fixed-window request counter, per server process. */
export function createRateLimiter(max: number, windowMs: number, now = Date.now, maxKeys = 10_000) {
  const windows = new Map<string, { resetAt: number; count: number }>();
  return {
    /** Returns 0 when allowed, otherwise the seconds to wait. */
    hit(key: string): number {
      const time = now();
      if (windows.size > 1000) {
        for (const [k, w] of windows) if (w.resetAt <= time) windows.delete(k);
      }
      let window = windows.get(key);
      if (!window || window.resetAt <= time) {
        window = { resetAt: time + windowMs, count: 0 };
        windows.set(key, window);
        // Bounds memory against a flood of made-up keys.
        if (windows.size > maxKeys) windows.delete(windows.keys().next().value!);
      }
      window.count++;
      return window.count <= max ? 0 : Math.ceil((window.resetAt - time) / 1000);
    },
  };
}
