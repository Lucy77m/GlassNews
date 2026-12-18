import { useCallback, useEffect, useRef, useState } from 'react'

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
    const onScroll = () => {
      const y = window.scrollY
      scrollMapRef.current.set(currentKeyRef.current, y)
      setShowScrollTop(y > 360)
      if (y > 240 && scrollReturnY !== null && Date.now() >= programmaticScrollUntilRef.current) {
        setScrollReturnY(null)
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [scrollReturnY])

  useEffect(() => {
    const saved = scrollMapRef.current.get(currentKey) ?? 0
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: saved })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [currentKey])

  useEffect(() => {
    return () => {
      if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current)
    }
  }, [])

  const rememberScroll = useCallback(() => {
    scrollMapRef.current.set(currentKeyRef.current, window.scrollY)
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
      window.scrollTo({ top: target, behavior: 'smooth' })
      return
    }
    const prevY = window.scrollY
    setScrollReturnY(prevY)
    programmaticScrollUntilRef.current = Date.now() + 800
    window.scrollTo({ top: 0, behavior: 'smooth' })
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
