/** Sweep idle keys at most once per active interval, without keeping the process alive with a timer. */
export function createPeriodicExpirySweep<K, V>(
  entries: Map<K, V>,
  expiresAt: (value: V) => number,
  intervalMs = 60_000,
) {
  let nextSweepAt = Number.NEGATIVE_INFINITY
  let previousNow = Number.NEGATIVE_INFINITY
  return (now: number) => {
    if (!Number.isFinite(now)) return
    const wentBack = now < previousNow
    previousNow = now
    if (!wentBack && now < nextSweepAt) return
    nextSweepAt = now + intervalMs
    for (const [key, value] of entries) {
      if (expiresAt(value) <= now) entries.delete(key)
    }
  }
}
