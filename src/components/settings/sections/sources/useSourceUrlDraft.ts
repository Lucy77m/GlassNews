import { useState } from 'react'

/** Typing is local; when the persisted setting changes, the new value owns the draft. */
export function useSourceUrlDraft(committed: string) {
  const [lastCommitted, setLastCommitted] = useState(committed)
  const [editedValue, setEditedValue] = useState<string | undefined>()

  if (committed !== lastCommitted) {
    setLastCommitted(committed)
    setEditedValue(undefined)
    return [committed, setEditedValue] as const
  }
  return [editedValue ?? committed, setEditedValue] as const
}
