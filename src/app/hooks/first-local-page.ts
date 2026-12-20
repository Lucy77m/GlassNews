/** Publish at most one local snapshot; the full sync owns status and the final page. */
export function watchFirstLocalPage<T>(
  signal: AbortSignal,
  isCurrent: () => boolean,
  read: () => Promise<T[]>,
  publish: (rows: T[]) => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let attempts = 0
  const active = () => !stopped && !signal.aborted && isCurrent()
  function stop() {
    stopped = true
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
  }
  function schedule() {
    if (!active() || attempts >= 14) { stop(); return }
    const delay = Math.min(8000, 1000 * 2 ** Math.min(attempts, 3))
    timer = setTimeout(() => { void poll() }, delay)
  }
  async function poll() {
    if (!active()) { stop(); return }
    attempts++
    let rows: T[]
    try { rows = await read() } catch { schedule(); return }
    if (!active()) { stop(); return }
    if (rows.length) { stop(); publish(rows); return }
    schedule()
  }
  signal.addEventListener('abort', stop, { once: true })
  schedule()
  return stop
}
