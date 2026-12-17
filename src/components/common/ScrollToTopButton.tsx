import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { RotateCcw } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useSettings } from '@/settings/store'
import { cn } from '@/lib/utils'

export const SCROLL_TOP_SHOW_THRESHOLD = 360
export const SCROLL_TOP_HIDE_THRESHOLD = 220
export const SCROLL_TOP_UNDO_WINDOW_MS = 6000
export const SCROLL_TOP_UNDO_DISMISS_DELTA = 120
export const SCROLL_TOP_PROGRESS_RADIUS = 12.5
const PROGRESS_CIRCUMFERENCE = 2 * Math.PI * SCROLL_TOP_PROGRESS_RADIUS

export type ScrollToTopButtonProps = {
  scrollRef: RefObject<HTMLElement | null>
  showProgressRing?: boolean
  resetKey?: string | number | null
  className?: string
}

export function resolveScrollBehavior(motionOff: boolean, prefersReducedMotion = false): ScrollBehavior {
  return motionOff || prefersReducedMotion ? 'auto' : 'smooth'
}

export function hasReducedMotionPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export function nextScrollTopVisible(currentlyVisible: boolean, scrollTop: number): boolean {
  if (currentlyVisible) return scrollTop > SCROLL_TOP_HIDE_THRESHOLD
  return scrollTop >= SCROLL_TOP_SHOW_THRESHOLD
}

export function computeScrollProgress(scrollTop: number, scrollHeight: number, clientHeight: number): number {
  const range = scrollHeight - clientHeight
  if (!Number.isFinite(range) || range <= 0) return 0
  const ratio = Math.min(1, Math.max(0, scrollTop / range))
  return Math.round(ratio * 100)
}

export function computeProgressDashOffset(progress: number): number {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(progress) ? progress : 0))
  return PROGRESS_CIRCUMFERENCE * (1 - clamped / 100)
}

export function ScrollToTopButton({
  scrollRef,
  showProgressRing = false,
  resetKey,
  className,
}: ScrollToTopButtonProps) {
  const { t } = useI18n()
  const { settings } = useSettings()
  const motionOff = settings.motion.mode === 'off'
  const [visible, setVisible] = useState(false)
  const [progress, setProgress] = useState(0)
  const [undoOrigin, setUndoOrigin] = useState<number | null>(null)
  const undoActiveRef = useRef(false)
  const undoArmedRef = useRef(false)
  const undoTimerRef = useRef<number | null>(null)

  const clearUndo = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current)
      undoTimerRef.current = null
    }
    undoActiveRef.current = false
    undoArmedRef.current = false
    setUndoOrigin(null)
  }, [])

  useEffect(() => () => {
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current)
    undoTimerRef.current = null
  }, [])

  useEffect(() => {
    clearUndo()
  }, [clearUndo, resetKey])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let raf = 0
    const update = () => {
      raf = 0
      const target = scrollRef.current
      if (!target) return
      const top = target.scrollTop
      setVisible((prev) => {
        const next = nextScrollTopVisible(prev, top)
        return prev === next ? prev : next
      })
      if (showProgressRing) {
        const pct = computeScrollProgress(top, target.scrollHeight, target.clientHeight)
        setProgress((prev) => (prev === pct ? prev : pct))
      }
      if (undoActiveRef.current) {
        if (top > SCROLL_TOP_UNDO_DISMISS_DELTA) {
          if (undoArmedRef.current) clearUndo()
        } else {
          undoArmedRef.current = true
        }
      }
    }
    const schedule = () => {
      if (raf) return
      raf = window.requestAnimationFrame(update)
    }
    update()
    el.addEventListener('scroll', schedule, { passive: true })
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    observer?.observe(el)
    return () => {
      if (raf) window.cancelAnimationFrame(raf)
      el.removeEventListener('scroll', schedule)
      observer?.disconnect()
    }
  }, [clearUndo, resetKey, scrollRef, showProgressRing])

  const scrollToPosition = (top: number, behavior: ScrollBehavior) => {
    const el = scrollRef.current
    if (!el) return
    try {
      el.scrollTo({ top, behavior })
    } catch {
      el.scrollTop = top
    }
  }

  const handleScrollTop = () => {
    const el = scrollRef.current
    if (!el) return
    const origin = el.scrollTop
    const behavior = resolveScrollBehavior(motionOff, hasReducedMotionPreference())
    scrollToPosition(0, behavior)
    if (origin <= 0) {
      clearUndo()
      return
    }
    undoActiveRef.current = true
    undoArmedRef.current = behavior === 'auto'
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current)
    undoTimerRef.current = window.setTimeout(() => {
      undoTimerRef.current = null
      undoActiveRef.current = false
      undoArmedRef.current = false
      setUndoOrigin(null)
    }, SCROLL_TOP_UNDO_WINDOW_MS)
    setUndoOrigin(origin)
  }

  const handleUndo = () => {
    const origin = undoOrigin
    clearUndo()
    if (origin !== null) scrollToPosition(origin, resolveScrollBehavior(motionOff, hasReducedMotionPreference()))
  }

  if (!visible && undoOrigin === null) return null
  const dashOffset = computeProgressDashOffset(progress)

  return (
    <div
      data-scroll-top-anchor=""
      className={cn('pointer-events-none absolute right-4 z-20 flex flex-col items-end gap-2', className)}
      style={{ bottom: 'calc(1rem + var(--gn-audio-dock-offset, 0px))' }}
    >
      {undoOrigin !== null && (
        <button
          type="button"
          onClick={handleUndo}
          className="gn-scroll-undo pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--rule)] bg-[var(--paper)] px-3 py-1.5 gn-meta font-medium text-[var(--ink)] shadow-[var(--shadow-popover)] hover:text-[var(--accent)]"
        >
          <RotateCcw size={12} aria-hidden />
          <span>{t('r22.scroll.undo')}</span>
        </button>
      )}
      {visible && (
        <button
          type="button"
          aria-label={
            showProgressRing
              ? `${t('r22.scroll.top')} · ${t('r22.scroll.progress')} ${progress}%`
              : t('r22.scroll.top')
          }
          title={t('r22.scroll.top')}
          onClick={handleScrollTop}
          className="gn-scroll-top pointer-events-auto relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-full border border-[var(--rule)] bg-[var(--paper)] text-[var(--ink)] shadow-[var(--shadow-popover)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
        >
          {showProgressRing && (
            <svg
              aria-hidden="true"
              width="28"
              height="28"
              viewBox="0 0 28 28"
              className="pointer-events-none absolute inset-0 m-auto -rotate-90"
            >
              <circle cx="14" cy="14" r="12.5" fill="none" stroke="var(--rule)" strokeWidth="2" />
              <circle
                cx="14"
                cy="14"
                r="12.5"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={`${PROGRESS_CIRCUMFERENCE}`}
                strokeDashoffset={`${dashOffset}`}
              />
            </svg>
          )}
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M7 11.5V2.5" />
            <path d="M3.2 6.2 7 2.5l3.8 3.7" />
          </svg>
        </button>
      )}
    </div>
  )
}
