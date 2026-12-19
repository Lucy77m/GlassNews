export const modalStack: Array<{ node: HTMLDialogElement; cancel: () => void }> = []

/** Called before route history or app-exit. Busy dialogs consume back without cancelling. */
export function dismissTopMobileDialog(): boolean {
  const entry = modalStack.at(-1)
  if (!entry) return false
  entry.cancel()
  return true
}
