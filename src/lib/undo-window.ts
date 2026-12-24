export const UNDO_MS = 5000

/** A countdown that waits while the reader is on the notification, then continues with what was left. */
export function openUndoWindow(onLapse: () => void, duration = UNDO_MS) {
  let left = duration
  let started = Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(lapse, left)
  let open = true

  function stop() {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  function lapse() {
    if (!open) return
    open = false
    stop()
    onLapse()
  }
  return {
    hold(next: boolean) {
      if (!open || next === (timer === undefined)) return
      if (next) {
        stop()
        left = Math.max(0, left - (Date.now() - started))
      } else {
        started = Date.now()
        timer = setTimeout(lapse, left)
      }
    },
    /** Returns false when the window has already closed. */
    undo(): boolean {
      if (!open) return false
      open = false
      stop()
      return true
    },
    lapse,
  }
}
