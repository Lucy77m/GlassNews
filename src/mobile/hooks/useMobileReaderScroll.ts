import { useEffect, useRef, useState } from 'react'
import { getMobileReadingProgress, saveMobileReadingProgress } from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'
import { maxScrollOf, moveScroll, readerScrollHost, scrollTopOf } from './mobile-scroll-host'

export function useMobileReaderScroll(repo: MobileRepository | null, url: string, ready: boolean) {
  const readerRootRef = useRef<HTMLElement>(null)
  const [scrollPercent, setScrollPercent] = useState(0)
  useEffect(() => {
    setScrollPercent(0)
    if (!repo || !ready) return
    const host = readerScrollHost(readerRootRef.current)
    let active = true
    let dirty: number | null = null
    let timer: number | undefined, frame: number | undefined
    let observed = false, lastY = scrollTopOf(host)
    const flush = () => {
      if (timer !== undefined) { window.clearTimeout(timer); timer = undefined }
      if (dirty !== null) {
        const ratio = dirty
        dirty = null
        void saveMobileReadingProgress(repo, url, ratio, 0).catch(() => {
          if (active && dirty === null) dirty = ratio
        })
      }
    }
    const update = () => {
      const max = maxScrollOf(host)
      if (!(max > 0)) return
      const y = scrollTopOf(host)
      if (!Number.isFinite(y)) return
      observed = true
      dirty = Math.max(0, Math.min(1, y / max))
      setScrollPercent(Math.round(dirty * 100))
      if (Math.abs(y - lastY) > 18) {
        if (y > lastY && y > 120) document.documentElement.dataset.readerImmersive = 'true'
        else if (y < lastY) delete document.documentElement.dataset.readerImmersive
        lastY = y
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(flush, 650)
    }
    const hidden = () => { if (document.visibilityState === 'hidden') flush() }
    host.addEventListener('scroll', update, { passive: true })
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hidden)
    void getMobileReadingProgress(repo, url).then(row => {
      if (!active || observed) return
      frame = window.requestAnimationFrame(() => {
        if (!active || observed) return
        const max = maxScrollOf(host)
        if (max > 0) {
          const ratio = Math.min(1, Math.max(0, row?.scroll_ratio ?? 0))
          moveScroll(host, Math.round(max * ratio))
          setScrollPercent(Math.round(ratio * 100))
        }
      })
    }).catch(() => { /* A missing progress record must not prevent reading. */ })
    return () => {
      active = false
      if (frame !== undefined) window.cancelAnimationFrame(frame)
      host.removeEventListener('scroll', update)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', flush)
      flush()
      delete document.documentElement.dataset.readerImmersive
    }
  }, [repo, url, ready])
  return { readerRootRef, scrollPercent }
}
