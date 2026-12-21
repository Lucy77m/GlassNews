export const ADAPTER_SOFT_TIMEOUT_MS = 9_000
export const RSS_SOFT_TIMEOUT_MS = 10_000

/** Start cooling on failure 3, double on 4, and cap at one hour thereafter. */
export function computeSyncCooldownUntil(failures: number, nowMs = Date.now()): string | null {
  if (!Number.isFinite(failures) || failures < 3) return null
  const minutes = failures >= 5 ? 60 : failures >= 4 ? 30 : 15
  return new Date(nowMs + minutes * 60_000).toISOString()
}

/** Never prolong a saved cooldown; clamp older longer policies when the failure timestamp is known. */
export function effectiveSyncCooldown(until: unknown, failures: number, lastAttemptAt: unknown): string | null {
  if (typeof until !== 'string' || !Number.isFinite(Date.parse(until))) return null
  if (typeof lastAttemptAt !== 'string' || !Number.isFinite(Date.parse(lastAttemptAt))) return until
  const limit = computeSyncCooldownUntil(failures, Date.parse(lastAttemptAt))
  return limit === null || Date.parse(limit) < Date.parse(until) ? limit : until
}

export function isSyncCooling(until: unknown, nowMs = Date.now()): boolean {
  return typeof until === 'string' && Date.parse(until) > nowMs
}

export function sourceSyncBudget(capMs: number, requestedMs?: number): number {
  return typeof requestedMs === 'number' && Number.isFinite(requestedMs) && requestedMs > 0
    ? Math.max(1, Math.min(capMs, Math.floor(requestedMs)))
    : capMs
}

export class SourceSyncDeadlineError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`单源请求超时 (${timeoutMs}ms)`)
    this.name = 'TimeoutError'
  }
}

/** One budget for a source including alternate UA, retries, redirects, body and parse. */
export async function withSourceSyncDeadline<T>(
  timeoutMs: number,
  work: (signal: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', cancel, { once: true })
  let rejectOnAbort: () => void = () => {}
  const deadline = new Promise<never>((_resolve, reject) => {
    rejectOnAbort = () => reject(controller.signal.reason)
    controller.signal.addEventListener('abort', rejectOnAbort, { once: true })
  })
  const timer = setTimeout(() => controller.abort(new SourceSyncDeadlineError(timeoutMs)), timeoutMs)
  try {
    const job = Promise.resolve().then(() => {
      controller.signal.throwIfAborted()
      return work(controller.signal)
    })
    return await Promise.race([job, deadline])
  } finally {
    clearTimeout(timer)
    controller.signal.removeEventListener('abort', rejectOnAbort)
    signal?.removeEventListener('abort', cancel)
  }
}
