import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type TouchEvent,
} from 'react'
import { cn } from '@/lib/utils'
import type { MobileTranslateFn } from './time-format'

const EDGE_GUARD_PX = 32
const HORIZONTAL_START_PX = 8
const HORIZONTAL_DOMINANCE_RATIO = 1.2
const ACTION_THRESHOLD_PX = 64
const MAX_OFFSET_PX = 92
const UNDO_WINDOW_MS = 3000
const UNDO_NOTICE_MS = 1600

type SwipeSide = 'left' | 'right'

interface UndoState {
  side: SwipeSide
  message: string
}

interface SurfaceState {
  message: string
  token: number
}

export interface SwipeableMobileRowProps {
  enabled: boolean
  t: MobileTranslateFn
  children: ReactNode
  onSwipeLeft?: () => void | Promise<void>
  onSwipeRight?: () => void | Promise<void>
  onUndoLeft?: () => void | Promise<void>
  onUndoRight?: () => void | Promise<void>
  leftMessage?: string
  rightMessage?: string
  className?: string
  testId?: string
}

/**
 * Stage A4 W5 — list row with 32px edge-guarded horizontal swipe gestures:
 * swipe left marks read, swipe right bookmarks, followed by a 3-second undo bar.
 * Vertical scrolling stays native via `touch-action: pan-y`; touch targets >= 44px.
 */
export function SwipeableMobileRow({
  enabled,
  t,
  children,
  onSwipeLeft,
  onSwipeRight,
  onUndoLeft,
  onUndoRight,
  leftMessage,
  rightMessage,
  className,
  testId,
}: SwipeableMobileRowProps) {
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [undo, setUndo] = useState<UndoState | null>(null)
  const [undoDone, setUndoDone] = useState<SurfaceState | null>(null)
  const offsetRef = useRef(0)
  const gestureRef = useRef<{
    startX: number
    startY: number
    locked: 'none' | 'horizontal' | 'vertical'
  } | null>(null)
  const suppressClickRef = useRef(false)
  const suppressTimerRef = useRef<number | null>(null)
  const undoTimerRef = useRef<number | null>(null)
  const noticeTimerRef = useRef<number | null>(null)

  const clearTimers = useCallback(() => {
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current)
      suppressTimerRef.current = null
    }
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current)
      undoTimerRef.current = null
    }
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current)
      noticeTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      clearTimers()
    }
  }, [clearTimers])

  const resetOffset = () => {
    offsetRef.current = 0
    setDragging(false)
    setOffset(0)
  }

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (!enabled || event.touches.length !== 1) return
    const touch = event.touches[0]!
    const viewport = typeof window !== 'undefined' ? window.innerWidth : 0
    if (viewport > 0 && (touch.clientX < EDGE_GUARD_PX || touch.clientX > viewport - EDGE_GUARD_PX)) {
      gestureRef.current = null
      return
    }
    gestureRef.current = { startX: touch.clientX, startY: touch.clientY, locked: 'none' }
  }

  const handleTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (!gesture || event.touches.length !== 1) return
    const touch = event.touches[0]!
    const dx = touch.clientX - gesture.startX
    const dy = touch.clientY - gesture.startY
    if (gesture.locked === 'none') {
      if (Math.abs(dx) < HORIZONTAL_START_PX && Math.abs(dy) < HORIZONTAL_START_PX) return
      if (Math.abs(dx) > Math.abs(dy) * HORIZONTAL_DOMINANCE_RATIO) {
        gesture.locked = 'horizontal'
        setDragging(true)
      } else {
        gesture.locked = 'vertical'
        return
      }
    }
    if (gesture.locked !== 'horizontal') return
    const next = Math.max(-MAX_OFFSET_PX, Math.min(MAX_OFFSET_PX, dx))
    offsetRef.current = next
    setOffset(next)
  }

  const showAction = useCallback(
    async (side: SwipeSide) => {
      const handler = side === 'left' ? onSwipeLeft : onSwipeRight
      if (!handler) return
      try {
        await Promise.resolve(handler())
      } catch {
        return
      }
      const message =
        side === 'left'
          ? (leftMessage ?? t('mobile.a4.swipe.markRead'))
          : (rightMessage ?? t('mobile.a4.swipe.bookmark'))
      setUndo({ side, message })
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current)
      undoTimerRef.current = window.setTimeout(() => {
        setUndo(null)
        undoTimerRef.current = null
      }, UNDO_WINDOW_MS)
    },
    [leftMessage, onSwipeLeft, onSwipeRight, rightMessage, t],
  )

  const handleTouchEnd = () => {
    const gesture = gestureRef.current
    gestureRef.current = null
    if (!gesture) return
    const finalOffset = offsetRef.current
    resetOffset()
    if (gesture.locked !== 'horizontal') return
    suppressClickRef.current = true
    if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current)
    suppressTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = false
      suppressTimerRef.current = null
    }, 360)
    if (finalOffset <= -ACTION_THRESHOLD_PX) {
      void showAction('left')
    } else if (finalOffset >= ACTION_THRESHOLD_PX) {
      void showAction('right')
    }
  }

  const handleTouchCancel = () => {
    gestureRef.current = null
    resetOffset()
  }

  const handleClickCapture = (event: MouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return
    event.preventDefault()
    event.stopPropagation()
    suppressClickRef.current = false
  }

  const handleUndo = async () => {
    if (!undo) return
    const current = undo
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current)
      undoTimerRef.current = null
    }
    setUndo(null)
    const undoHandler = current.side === 'left' ? onUndoLeft : onUndoRight
    if (undoHandler) {
      try {
        await Promise.resolve(undoHandler())
      } catch {
        // Undo failures are non-fatal; the next refresh reconciles state.
      }
    }
    const doneMessage =
      current.side === 'left'
        ? t('mobile.a4.swipe.markReadUndone')
        : t('mobile.a4.swipe.bookmarkUndone')
    setUndoDone({ message: doneMessage, token: Date.now() })
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => {
      setUndoDone(null)
      noticeTimerRef.current = null
    }, UNDO_NOTICE_MS)
  }

  const actionHintLeft = offset < 0 && onSwipeLeft
  const actionHintRight = offset > 0 && onSwipeRight
  const activeMessage =
    actionHintLeft && leftMessage
      ? leftMessage
      : actionHintRight && rightMessage
        ? rightMessage
        : ''

  return (
    <div className={cn('gn-swipe-row', className)} data-testid={testId ?? 'swipeable-row'}>
      <div className="gn-swipe-row-track" aria-hidden="true">
        <span className="gn-swipe-row-hint gn-swipe-row-hint-left">
          {actionHintLeft ? activeMessage || t('mobile.a4.swipe.markRead') : ''}
        </span>
        <span className="gn-swipe-row-hint gn-swipe-row-hint-right">
          {actionHintRight ? activeMessage || t('mobile.a4.swipe.bookmark') : ''}
        </span>
      </div>
      <div
        className="gn-swipe-row-content"
        style={{
          transform: `translateX(${offset}px)`,
          transition: dragging ? 'none' : 'transform 160ms ease-out',
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onClickCapture={handleClickCapture}
        onKeyDownCapture={handleClickCapture}
      >
        {children}
      </div>

      {undo ? (
        <div
          className="gn-mobile-undo-bar"
          role="status"
          aria-live="polite"
          data-testid="swipe-undo-bar"
        >
          <span className="truncate">{undo.message}</span>
          <button
            type="button"
            onClick={() => void handleUndo()}
            className="gn-mobile-touch shrink-0 rounded-full border border-[var(--sheet)] px-3 text-xs font-semibold text-[var(--sheet)]"
            data-testid="swipe-undo-btn"
          >
            {t('mobile.a4.swipe.undo')}
          </button>
        </div>
      ) : null}
      {undoDone ? (
        <div
          key={undoDone.token}
          className="gn-mobile-undo-bar"
          role="status"
          aria-live="polite"
          data-testid="swipe-undo-done"
        >
          <span className="truncate">{undoDone.message}</span>
        </div>
      ) : null}
    </div>
  )
}
