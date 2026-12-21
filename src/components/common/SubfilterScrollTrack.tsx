import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { scrollLeftForTrackClick, scrollLeftFromThumbDrag, type SubfilterThumbGeometry } from '@/lib/subfilter-scroll'
import { useI18n } from '@/i18n/useI18n'

const KEYBOARD_STEP_PX = 40

export function SubfilterScrollTrack({
  trackRef, scrollerId, thumb, scrollLeftPx, getScrollLeft, setScrollLeft, scrollByStep,
}: {
  trackRef: RefObject<HTMLDivElement | null>
  scrollerId: string
  thumb: SubfilterThumbGeometry
  scrollLeftPx: number
  getScrollLeft: () => number
  setScrollLeft: (value: number) => void
  scrollByStep: (delta: number, smooth?: boolean) => void
}) {
  const { t } = useI18n()
  const [draggingThumb, setDraggingThumb] = useState(false)
  const thumbDragRef = useRef<{
    pointerId: number
    startX: number
    startScrollLeft: number
    thumbTravelPx: number
    maxScroll: number
  } | null>(null)

  function startThumbDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return
    const track = event.currentTarget
    event.preventDefault()
    track.setPointerCapture(event.pointerId)
    thumbDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScrollLeft: getScrollLeft(),
      thumbTravelPx: thumb.thumbTravelPx,
      maxScroll: thumb.maxScroll,
    }
    setDraggingThumb(true)
  }

  function moveThumbDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = thumbDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setScrollLeft(scrollLeftFromThumbDrag({
      startScrollLeft: drag.startScrollLeft,
      deltaX: event.clientX - drag.startX,
      maxScroll: drag.maxScroll,
      thumbTravelPx: drag.thumbTravelPx,
    }))
  }

  function endThumbDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = thumbDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    thumbDragRef.current = null
    setDraggingThumb(false)
    const track = event.currentTarget
    if (track.hasPointerCapture(drag.pointerId)) track.releasePointerCapture(drag.pointerId)
  }

  function handleTrackPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const track = event.currentTarget
    if (event.button !== 0 || !event.isPrimary) return
    if ((event.target as Element).closest('[data-subfilter-thumb]')) {
      startThumbDrag(event)
      return
    }
    const rect = track.getBoundingClientRect()
    setScrollLeft(scrollLeftForTrackClick({
      clickX: event.clientX - rect.left,
      trackWidth: rect.width,
      thumbWidthPx: thumb.thumbWidthPx,
      maxScroll: thumb.maxScroll,
    }))
  }

  function handleTrackKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      scrollByStep(-KEYBOARD_STEP_PX, false)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      scrollByStep(KEYBOARD_STEP_PX, false)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setScrollLeft(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setScrollLeft(thumb.maxScroll)
    }
  }

  return (
    <div ref={trackRef} role="scrollbar" aria-controls={scrollerId} aria-orientation="horizontal" aria-label={t('common.secondaryLabelHorizontalScrolling')}
      aria-valuemin={0} aria-valuemax={Math.round(thumb.maxScroll)} aria-valuenow={Math.round(scrollLeftPx)}
      tabIndex={0} data-dragging={draggingThumb ? 'true' : undefined}
      className="gn-subfilter-track"
      onPointerDown={handleTrackPointerDown} onPointerMove={moveThumbDrag}
      onPointerUp={endThumbDrag} onPointerCancel={endThumbDrag} onLostPointerCapture={endThumbDrag}
      onKeyDown={handleTrackKeyDown}>
      <div data-subfilter-thumb="" className="gn-subfilter-thumb"
        style={{ width: thumb.thumbWidthPx, transform: `translate(${thumb.thumbLeftPx}px, -50%)` }} />
    </div>
  )
}
