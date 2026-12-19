import { useLayoutEffect, useMemo, useRef } from 'react'

// A new scope invalidates callbacks retained by a previous screen or filter.
export function useRequestScope(key: unknown = null, onFailure?: () => void) {
  const notify = useRef(onFailure)
  useLayoutEffect(() => { notify.current = onFailure }, [onFailure])
  const scope = useMemo(() => {
    let mounted = false
    let version = 0
    return {
      key,
      mount() {
        mounted = true
        return () => { mounted = false; version++ }
      },
      begin() {
        const id = ++version
        return () => mounted && version === id
      },
      finish(reset: (busy: false) => void, current?: () => boolean) {
        if (mounted && (!current || current())) reset(false)
      },
      active: () => mounted,
      fail: () => { if (mounted) notify.current?.() },
    }
  }, [key])
  useLayoutEffect(() => scope.mount(), [scope])
  return scope
}
