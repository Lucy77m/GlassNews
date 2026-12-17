
import { tr } from '@/i18n/runtime'

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

/** Coalesce pending snapshots while keeping writes ordered. Failed data stays available for retry. */
export function createSerializedSave<T>(
  write: (value: T) => Promise<void>,
  report: (status: SaveStatus, error?: string) => void,
  delay = 150,
) {
  let pending: { value: T } | undefined
  let latest: { value: T } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let failure: unknown
  let running = false
  let settled: Promise<void> = Promise.resolve()

  async function drain(): Promise<void> {
    if (running || !pending) return
    running = true
    report('saving')
    while (pending) {
      const current = pending
      pending = undefined
      try {
        await write(current.value)
        failure = undefined
      } catch (error) {
        failure = error
        if (pending) continue
        running = false
        report('error', error instanceof Error ? error.message : tr('common.localSaveFailed'))
        return
      }
    }
    running = false
    report('saved')
  }

  function flush(): Promise<void> {
    if (!running) settled = drain()
    return settled
  }

  const flushUntilIdle = async (): Promise<void> => {
    await flush()
    if (pending || running) {
      await flushUntilIdle()
      return
    }
    if (failure) throw failure
  }

  return {
    flush: flushUntilIdle,
    schedule(value: T) {
      latest = { value }
      pending = latest
      report('saving')
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        void flush()
      }, delay)
    },
    retry() {
      pending = latest
      void flush()
    },
    async discardPending() {
      if (timer) clearTimeout(timer)
      timer = undefined
      pending = undefined
      latest = undefined
      failure = undefined
      await settled
    },
  }
}
