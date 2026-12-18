import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react'
import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react'
import type { PaperThemeId } from '@/styles/palette'
import type { MobileTranslateFn } from './time-format'

const MIN_SCALE = 1
const MAX_SCALE = 4
const DOUBLE_TAP_SCALE = 1.8
const ZOOM_STEP = 0.5
const TAP_MAX_DISTANCE = 12
const TAP_MAX_DURATION_MS = 260
const DOUBLE_TAP_WINDOW_MS = 320
const CHARCOAL_INK_FILTER = 'brightness(0.88)'

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(value * 100) / 100))
}

function clampOffset(value: number, scale: number, viewport: number): number {
  const limit = Math.max(0, (viewport * (scale - 1)) / 2 + 24)
  return Math.max(-limit, Math.min(limit, value))
}

function touchDistance(touches: { length: number; [index: number]: { clientX: number; clientY: number } }): number {
  if (touches.length < 2) return 0
  const a = touches[0]
  const b = touches[1]
  if (!a || !b) return 0
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
}

interface GestureState {
  mode: 'pan' | 'pinch'
  startX: number
  startY: number
  startOffsetX: number
  startOffsetY: number
  startDistance: number
  startScale: number
  moved: boolean
  startedAt: number
}

export interface MobilePinchLightboxProps {
  src: string
  alt: string
  paperTheme: PaperThemeId
  t: MobileTranslateFn
  onClose: () => void
}

/**
 * Stage A4 W5 — reader image lightbox with two-finger pinch zoom, double-tap zoom,
 * panning while zoomed and a soft `brightness(0.88)` dim on the `charcoal-ink` night paper.
 * Zero glass hosts, zero hex literals, touch targets >= 44px.
 */
export function MobilePinchLightbox({ src, alt, paperTheme, t, onClose }: MobilePinchLightboxProps) {
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const scaleRef = useRef(1)
  const offsetRef = useRef({ x: 0, y: 0 })
  const gestureRef = useRef<GestureState | null>(null)
  const lastTapAtRef = useRef(0)

  const applyTransform = useCallback((nextScale: number, nextOffset: { x: number; y: number }) => {
    scaleRef.current = nextScale
    offsetRef.current = nextOffset
    setScale(nextScale)
    setOffset(nextOffset)
  }, [])

  const resetZoom = useCallback(() => {
    applyTransform(1, { x: 0, y: 0 })
  }, [applyTransform])

  const zoomBy = useCallback(
    (delta: number) => {
      const nextScale = clampScale(scaleRef.current + delta)
      if (nextScale <= 1) {
        applyTransform(1, { x: 0, y: 0 })
        return
      }
      const viewport = typeof window !== 'undefined' ? window.innerWidth : 360
      applyTransform(nextScale, {
        x: clampOffset(offsetRef.current.x, nextScale, viewport),
        y: clampOffset(offsetRef.current.y, nextScale, viewport),
      })
    },
    [applyTransform],
  )

  const toggleDoubleZoom = useCallback(() => {
    if (scaleRef.current > 1.01) {
      applyTransform(1, { x: 0, y: 0 })
    } else {
      applyTransform(DOUBLE_TAP_SCALE, { x: 0, y: 0 })
    }
  }, [applyTransform])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (event.touches.length === 2) {
      gestureRef.current = {
        mode: 'pinch',
        startX: 0,
        startY: 0,
        startOffsetX: offsetRef.current.x,
        startOffsetY: offsetRef.current.y,
        startDistance: touchDistance(event.touches),
        startScale: scaleRef.current,
        moved: true,
        startedAt: Date.now(),
      }
      return
    }
    if (event.touches.length === 1) {
      const touch = event.touches[0]!
      gestureRef.current = {
        mode: 'pan',
        startX: touch.clientX,
        startY: touch.clientY,
        startOffsetX: offsetRef.current.x,
        startOffsetY: offsetRef.current.y,
        startDistance: 0,
        startScale: scaleRef.current,
        moved: false,
        startedAt: Date.now(),
      }
    }
  }

  const handleTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (!gesture) return
    if (gesture.mode === 'pinch' && event.touches.length >= 2) {
      const distance = touchDistance(event.touches)
      if (gesture.startDistance <= 0 || distance <= 0) return
      const nextScale = clampScale(gesture.startScale * (distance / gesture.startDistance))
      const viewport = typeof window !== 'undefined' ? window.innerWidth : 360
      const baseOffset = {
        x: clampOffset(gesture.startOffsetX, nextScale, viewport),
        y: clampOffset(gesture.startOffsetY, nextScale, viewport),
      }
      applyTransform(nextScale, baseOffset)
      return
    }
    if (gesture.mode === 'pan' && event.touches.length === 1 && scaleRef.current > 1) {
      const touch = event.touches[0]!
      const dx = touch.clientX - gesture.startX
      const dy = touch.clientY - gesture.startY
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) gesture.moved = true
      const viewport = typeof window !== 'undefined' ? window.innerWidth : 360
      applyTransform(scaleRef.current, {
        x: clampOffset(gesture.startOffsetX + dx, scaleRef.current, viewport),
        y: clampOffset(gesture.startOffsetY + dy, scaleRef.current, viewport),
      })
    }
  }

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (event.touches.length > 0) return
    gestureRef.current = null
    if (!gesture) return
    if (gesture.mode === 'pinch') {
      if (scaleRef.current <= 1.01) applyTransform(1, { x: 0, y: 0 })
      return
    }
    if (gesture.moved || Date.now() - gesture.startedAt > TAP_MAX_DURATION_MS) {
      lastTapAtRef.current = 0
      return
    }
    const touch = event.changedTouches[0]
    if (touch) {
      const dx = Math.abs(touch.clientX - gesture.startX)
      const dy = Math.abs(touch.clientY - gesture.startY)
      if (dx > TAP_MAX_DISTANCE || dy > TAP_MAX_DISTANCE) return
    }
    const now = Date.now()
    if (now - lastTapAtRef.current <= DOUBLE_TAP_WINDOW_MS) {
      lastTapAtRef.current = 0
      toggleDoubleZoom()
    } else {
      lastTapAtRef.current = now
    }
  }

  const handleTouchCancel = () => {
    gestureRef.current = null
    lastTapAtRef.current = 0
    if (scaleRef.current <= 1.01) applyTransform(1, { x: 0, y: 0 })
  }

  const darkPaper = paperTheme === 'charcoal-ink'
  const zoomPercent = `${Math.round(scale * 100)}%`

  return (
    <dialog
      open
      className="gn-mobile-lightbox m-0 h-screen w-screen max-h-none max-w-none border-0"
      aria-label={alt || t('mobile.a2.reader.closeLightbox')}
      data-testid="reader-image-lightbox"
      data-paper-theme={paperTheme}
    >
      <button
        type="button"
        onClick={onClose}
        className="gn-mobile-touch fixed right-4 top-4 z-10 inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] bg-[var(--sheet)] px-3.5 text-xs font-medium text-[var(--ink)]"
        aria-label={t('mobile.a2.reader.closeLightbox')}
        data-testid="mobile-lightbox-close"
      >
        <X className="h-4 w-4" />
        <span>{t('mobile.a2.reader.closeLightbox')}</span>
      </button>

      <div
        className="gn-pinch-stage flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onDoubleClick={toggleDoubleZoom}
        data-testid="mobile-pinch-lightbox"
      >
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          draggable={false}
          className="gn-pinch-image max-h-[82vh] max-w-full select-none rounded-lg object-contain"
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            filter: darkPaper ? CHARCOAL_INK_FILTER : undefined,
            transition: gestureRef.current ? 'none' : 'transform 140ms ease-out',
          }}
        />
      </div>

      <div className="flex items-center justify-center gap-1.5 pb-2 pt-3">
        <button
          type="button"
          onClick={() => zoomBy(-ZOOM_STEP)}
          className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule-strong)] bg-[var(--sheet)] text-[var(--ink)]"
          aria-label={t('mobile.a4.lightbox.zoomOut')}
          data-testid="mobile-lightbox-zoom-out"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <span className="min-w-[56px] text-center text-xs font-medium text-white/90" aria-live="polite">
          {zoomPercent}
        </span>
        <button
          type="button"
          onClick={() => zoomBy(ZOOM_STEP)}
          className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule-strong)] bg-[var(--sheet)] text-[var(--ink)]"
          aria-label={t('mobile.a4.lightbox.zoomIn')}
          data-testid="mobile-lightbox-zoom-in"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={resetZoom}
          className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule-strong)] bg-[var(--sheet)] text-[var(--ink)]"
          aria-label={t('mobile.a4.lightbox.reset')}
          data-testid="mobile-lightbox-reset"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
        <span className="ml-1 text-xs text-white/80">{t('mobile.a4.lightbox.hint')}</span>
      </div>
    </dialog>
  )
}
