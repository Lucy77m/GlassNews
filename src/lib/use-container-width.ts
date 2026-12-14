import { useEffect, useRef, useState } from 'react'

export function useContainerWidth<T extends HTMLElement = HTMLDivElement>(
  fallbackWidth: number,
  minWidth = 180,
) {
  const containerRef = useRef<T | null>(null)
  const [width, setWidth] = useState(fallbackWidth)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const sync = () => {
      const measured = Math.round(el.getBoundingClientRect().width)
      if (measured > 0) {
        const clamped = Math.max(minWidth, measured)
        setWidth((prev) => (prev === clamped ? prev : clamped))
      }
    }

    sync()

    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => sync())
    ro.observe(el)
    return () => ro.disconnect()
  }, [minWidth])

  return { containerRef, width }
}
