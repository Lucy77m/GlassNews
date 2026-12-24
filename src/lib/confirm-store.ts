import { useSyncExternalStore } from 'react'

export type ConfirmRequest = {
  /** Names the object, e.g. which topic is about to be deleted. */
  title: string
  /** Says what happens and whether it can be undone. */
  body: string
  confirmLabel: string
  danger?: boolean
}
type Pending = ConfirmRequest & { id: number; settle: (confirmed: boolean) => void }

let pending: Pending | null = null
let nextId = 0
const listeners = new Set<() => void>()
const publish = (next: Pending | null) => {
  pending = next
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const getPending = () => pending

/** Replaces window.confirm. A second request cancels the first, so no caller waits forever. */
export function requestConfirm(request: ConfirmRequest): Promise<boolean> {
  pending?.settle(false)
  return new Promise((resolve) => {
    const id = ++nextId
    publish({ ...request, id, settle: (confirmed) => {
      if (pending?.id === id) publish(null)
      resolve(confirmed)
    } })
  })
}

export const useConfirmRequest = () => useSyncExternalStore(subscribe, getPending, getPending)
