import { EditorialButton } from '@/components/common/EditorialButton'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { RotateCcw } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useSettings } from '@/settings/store'
import { cn } from '@/lib/utils'
import {
  SCROLL_TOP_PROGRESS_RADIUS,
  SCROLL_TOP_UNDO_DISMISS_DELTA,
  SCROLL_TOP_UNDO_WINDOW_MS,
  computeProgressDashOffset,
  computeScrollProgress,
  hasReducedMotionPreference,
  isScrollResetResidue,
  nextScrollTopVisible,
  resolveScrollBehavior,
} from '@/lib/scroll-top'

const PROGRESS_CIRCUMFERENCE = 2 * Math.PI * SCROLL_TOP_PROGRESS_RADIUS

export type ScrollToTopButtonProps = {
  scrollRef: RefObject<HTMLElement | null>
  showProgressRing?: boolean
  resetKey?: string | number | null
  className?: string
}

export function ScrollToTopButton({
  scrollRef,
  showProgressRing = false,
  resetKey,
  className,
}: ScrollToTopButtonProps) {
  const { t } = useI18n()
  const { settings } = useSettings()
  const motionOff = settings.motion.mode === 'off' || settings.appearance.motion === 'reduce'
  const showRing = showProgressRing && !motionOff && !hasReducedMotionPreference()
  const [visible, setVisible] = useState(false)
  const [progress, setProgress] = useState(0)
  const [undoMeta, setUndoMeta] = useState<{ key: ScrollToTopButtonProps['resetKey']; origin: number } | null>(null)
  const [undoKeyState, setUndoKeyState] = useState(resetKey)
  const undoOrigin = undoMeta !== null && undoMeta.key === resetKey ? undoMeta.origin : null
  const undoActiveRef = useRef(false)
  const undoArmedRef = useRef(false)
  const undoTimerRef = useRef<number | null>(null)
  const settleRef = useRef<AbortController | null>(null)

  const clearUndo = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current)
      undoTimerRef.current = null
    }
    undoActiveRef.current = false
    undoArmedRef.current = false
    setUndoMeta(null)
  }, [])

  useEffect(() => () => {
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current)
    undoTimerRef.current = null
    undoActiveRef.current = false
    undoArmedRef.current = false
    settleRef.current?.abort()
  }, [resetKey])

  if (undoKeyState !== resetKey) {
    setUndoKeyState(resetKey)
    setUndoMeta(null)
  }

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
    settleRef.current?.abort()
    if (behavior === 'smooth' && top > el.scrollTop) {
      const controller = new AbortController()
      settleRef.current = controller
      const { signal } = controller
      const release = () => controller.abort()
      for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) el.addEventListener(type, release, { signal, passive: true })
      let previous = el.scrollTop
      let step = 0
      el.addEventListener('scroll', () => {
        const current = el.scrollTop
        const reset = isScrollResetResidue(previous, current, step)
        if (reset || current >= top - 1) release()
        if (reset) el.scrollTop = 0
        step = Math.max(step, current - previous)
        previous = current
      }, { signal, passive: true })
    }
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
      setUndoMeta((prev) => (prev && prev.key === resetKey ? null : prev))
    }, SCROLL_TOP_UNDO_WINDOW_MS)
    setUndoMeta({ key: resetKey, origin })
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
        <EditorialButton
          type="button"
          onClick={handleUndo}
          data-gn-scroll-undo=""
          variant="plain" className="pointer-events-auto inline-flex items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-3 py-1.5 gn-meta font-medium text-[var(--ink)] shadow-[var(--shadow-popover)] hover:text-[var(--accent)]"
        >
          <RotateCcw size={14} aria-hidden />
          <span>{t('r22.scroll.undo')}</span>
        </EditorialButton>
      )}
      {visible && (
        <EditorialButton
          type="button"
          aria-label={
            showProgressRing
              ? `${t('r22.scroll.top')} · ${t('r22.scroll.progress')} ${progress}%`
              : t('r22.scroll.top')
          }
          title={t('r22.scroll.top')}
          onClick={handleScrollTop}
          data-gn-scroll-top=""
          variant="plain" className="pointer-events-auto relative grid size-9 shrink-0 place-items-center rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] text-[var(--ink)] shadow-[var(--shadow-popover)] hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
        >
          {showRing && (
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
        </EditorialButton>
      )}
    </div>
  )
}
