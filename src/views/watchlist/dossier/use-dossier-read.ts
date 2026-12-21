import { useCallback, useEffect, useState } from 'react'
import { useRequestScope } from '@/lib/use-request-scope'

type ReadState<T> = {
  scope: ReturnType<typeof useRequestScope>
  phase: 'loading' | 'ready' | 'error'
  value?: T
}

export function useDossierRead<T>(
  key: string,
  read: () => Promise<T>,
  onRead?: (value: T) => void,
  enabled = true,
) {
  const scope = useRequestScope(key)
  const [state, setState] = useState<ReadState<T> | null>(null)
  const reload = useCallback(async () => {
    if (!enabled || !scope.active()) return
    const current = scope.begin()
    setState((before) => ({ scope, phase: 'loading', value: before?.scope === scope ? before.value : undefined }))
    let value: T
    try {
      value = await read()
    } catch {
      if (current()) setState((before) => ({ scope, phase: 'error', value: before?.scope === scope ? before.value : undefined }))
      return
    }
    if (current()) {
      setState({ scope, phase: 'ready', value })
      onRead?.(value)
    }
  }, [enabled, scope, read, onRead])
  useEffect(() => { void reload() }, [reload])

  const apply = useCallback((update: (value: T) => T) => {
    if (!scope.active()) return
    setState((before) => before?.scope === scope && before.value !== undefined
      ? { ...before, value: update(before.value) }
      : before)
  }, [scope])
  const current = state?.scope === scope ? state : null
  return { value: current?.value, phase: current?.phase ?? (enabled ? 'loading' : 'ready'), reload, apply, active: scope.active } as const
}
