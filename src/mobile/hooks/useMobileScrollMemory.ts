import { useCallback, useEffect, useRef, useState } from 'react'
import { moveScroll, routeScrollHost, scrollTopOf } from './mobile-scroll-host'

/**
 * Stage A4 W6 — scroll memory, back-to-top hysteresis and 6s cancelable return pill.
 * Keeps MobileApp under its line guard without changing any visible behavior.
 */
export function useMobileScrollMemory(currentKey: string) {
  const [showScrollTop, setShowScrollTop] = useState(false)
  const [scrollReturnY, setScrollReturnY] = useState<number | null>(null)
  const scrollMapRef = useRef<Map<string, number>>(new Map())
  const returnTimerRef = useRef<number | null>(null)
  const programmaticScrollUntilRef = useRef(0)
  const currentKeyRef = useRef(currentKey)

  useEffect(() => {
    currentKeyRef.current = currentKey
  }, [currentKey])

  useEffect(() => {
    const onScroll = (event: Event) => {
      const host = routeScrollHost(currentKeyRef.current)
      if (event.target !== host && !(host === window && event.target === document)) return
      const y = scrollTopOf(host)
      scrollMapRef.current.set(currentKeyRef.current, y)
      setShowScrollTop(y > 360)
      if (y > 240 && scrollReturnY !== null && Date.now() >= programmaticScrollUntilRef.current) {
        setScrollReturnY(null)
      }
    }
    document.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('scroll', onScroll)
    }
  }, [scrollReturnY])

  useEffect(() => {
    // The reader restores a per-article ratio from durable storage after layout.
    if (/^route:\d+:reader:/.test(currentKey)) return
    const saved = scrollMapRef.current.get(currentKey) ?? 0
    const frame = window.requestAnimationFrame(() => {
      moveScroll(routeScrollHost(currentKey), saved)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [currentKey])

  useEffect(() => {
    return () => {
      if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current)
    }
  }, [])

  const rememberScroll = useCallback(() => {
    scrollMapRef.current.set(currentKeyRef.current, scrollTopOf(routeScrollHost(currentKeyRef.current)))
  }, [])

  const clearScrollReturn = useCallback(() => {
    setScrollReturnY(null)
  }, [])

  const handleScrollTopOrReturn = useCallback(() => {
    if (scrollReturnY !== null) {
      const target = scrollReturnY
      setScrollReturnY(null)
      if (returnTimerRef.current !== null) {
        window.clearTimeout(returnTimerRef.current)
        returnTimerRef.current = null
      }
      moveScroll(routeScrollHost(currentKeyRef.current), target, true)
      return
    }
    const prevY = scrollTopOf(routeScrollHost(currentKeyRef.current))
    setScrollReturnY(prevY)
    programmaticScrollUntilRef.current = Date.now() + 800
    moveScroll(routeScrollHost(currentKeyRef.current), 0, true)
    if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current)
    returnTimerRef.current = window.setTimeout(() => {
      setScrollReturnY(null)
      returnTimerRef.current = null
    }, 6000)
  }, [scrollReturnY])

  return {
    showScrollTop,
    scrollReturnY,
    rememberScroll,
    clearScrollReturn,
    handleScrollTopOrReturn,
  }
}
