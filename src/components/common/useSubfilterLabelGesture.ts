import { useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createSubfilterDragClickGuard, isHorizontalDrag } from '@/lib/subfilter-scroll'
import { prefersReducedMotion } from './useSubfilterScrollLayout'

export function useSubfilterLabelGesture(
  expanded: boolean,
  setScrollLeft: (value: number) => void,
  onSelect: (id: string) => void,
) {
  const [draggingLabels, setDraggingLabels] = useState(false)
  const labelDragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startScrollLeft: number
    moved: boolean
  } | null>(null)
  const [dragClickGuard] = useState(createSubfilterDragClickGuard)

  function handleSelect(id: string, event: MouseEvent<HTMLButtonElement>) {
    if (dragClickGuard.consumePointerClick(event.detail)) return
    event.currentTarget.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      inline: 'nearest',
      block: 'nearest',
    })
    onSelect(id)
  }

  function startLabelDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return
    dragClickGuard.beginPointerGesture()
    if (expanded) return
    labelDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startScrollLeft: event.currentTarget.scrollLeft,
      moved: false,
    }
  }

  function moveLabelDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = labelDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const deltaX = event.clientX - drag.startX
    if (!drag.moved) {
      if (!isHorizontalDrag(deltaX, event.clientY - drag.startY)) return
      drag.moved = true
      dragClickGuard.markHorizontalDrag()
      setDraggingLabels(true)
      if (!event.currentTarget.hasPointerCapture(drag.pointerId)) {
        event.currentTarget.setPointerCapture(drag.pointerId)
      }
    }
    setScrollLeft(drag.startScrollLeft - deltaX)
  }

  function endLabelDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = labelDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    labelDragRef.current = null
    setDraggingLabels(false)
    if (event.currentTarget.hasPointerCapture(drag.pointerId)) {
      event.currentTarget.releasePointerCapture(drag.pointerId)
    }
  }

  return { draggingLabels, handleSelect, startLabelDrag, moveLabelDrag, endLabelDrag }
}
