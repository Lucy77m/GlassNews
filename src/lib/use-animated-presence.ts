import { useEffect, useState } from 'react'

function isReducedMotion(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'off'
  )
}

export function useAnimatedPresence(
  open: boolean,
  exitDurationMs = 170,
): { mounted: boolean; exiting: boolean } {
  const [mounted, setMounted] = useState(open)
  const [exiting, setExiting] = useState(false)

  useEffect(() => {
    if (open) {
      setMounted(true)
      setExiting(false)
      return
    }

    if (!mounted) return

    if (isReducedMotion()) {
      setMounted(false)
      setExiting(false)
      return
    }

    setExiting(true)
    const timer = window.setTimeout(() => {
      setMounted(false)
      setExiting(false)
    }, exitDurationMs)

    return () => window.clearTimeout(timer)
  }, [open, mounted, exitDurationMs])

  return { mounted, exiting }
}
