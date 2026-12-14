import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { CategoryDropTarget } from './category-preferences'

type Drag = { id: string; pointer: number; x: number; y: number; element: HTMLElement; started: boolean }

export function usePointerReorder(onDrop: (id: string, target: CategoryDropTarget) => void) {
  const root = useRef<HTMLDivElement>(null)
  const pending = useRef<Drag | null>(null)
  const swallowClick = useRef(false)
  const [dragging, setDragging] = useState<string | null>(null)
  const [target, setTarget] = useState<CategoryDropTarget | null>(null)

  function cancel() {
    const drag = pending.current
    pending.current = null
    if (drag?.element.hasPointerCapture(drag.pointer)) drag.element.releasePointerCapture(drag.pointer)
    setDragging(null)
    setTarget(null)
  }

  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !pending.current?.started) return
      event.stopPropagation()
      cancel()
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  }, [])

  function findTarget(x: number, y: number): CategoryDropTarget | null {
    const hit = document.elementFromPoint(x, y)
    const zone = hit?.closest<HTMLElement>('[data-category-zone]')
    if (!zone || !root.current?.contains(zone)) return null
    const group = zone.dataset.categoryZone as CategoryDropTarget['group']
    const row = hit?.closest<HTMLElement>('[data-reorder-row]')
    if (!row) return { group }
    const rect = row.getBoundingClientRect()
    return { group, target: row.dataset.reorderRow, edge: y < rect.top + rect.height / 2 ? 'before' : 'after' }
  }

  return {
    root, dragging, target,
    start(id: string, event: PointerEvent<HTMLElement>) {
      if (!event.isPrimary || event.button !== 0) return
      swallowClick.current = false
      pending.current = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY,
        element: event.currentTarget, started: false }
    },
    move(event: PointerEvent<HTMLElement>) {
      const drag = pending.current
      if (!drag || drag.pointer !== event.pointerId) return
      if (!drag.started) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return
        drag.element.setPointerCapture(drag.pointer)
        drag.started = true
        swallowClick.current = true
        setDragging(drag.id)
      }
      setTarget(findTarget(event.clientX, event.clientY))
    },
    finish(event: PointerEvent<HTMLElement>) {
      const drag = pending.current
      if (!drag || drag.pointer !== event.pointerId) return
      const drop = drag.started && findTarget(event.clientX, event.clientY)
      cancel()
      if (drag.started) window.setTimeout(() => { swallowClick.current = false }, 0)
      if (drop) onDrop(drag.id, drop)
    },
    cancel,
    consumeClick() {
      const value = swallowClick.current
      swallowClick.current = false
      return value
    },
  }
}
