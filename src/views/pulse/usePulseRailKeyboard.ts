import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { TopicCluster } from '@/contracts/glassnews'
import { isWindowsEditorialMenu, useEditorialMenuOpen } from '@/lib/editorial-context-menu'
import {
  getReadingFlowTarget, hasReadingFlowMenu, isReadingFlowGloballyBlocked, isReadingFlowInteractive,
  isReadingFlowVisible, PULSE_KEY_RAIL, PULSE_KEY_ROW, READING_FLOW_ROOT, resolveReadingFlowKey,
} from '@/lib/reading-flow-keys'
import { computeNextListIndex } from '@/lib/use-list-keyboard-nav'

type Options = {
  active: boolean
  blocked: boolean
  collapsed: boolean
  items: readonly TopicCluster[]
  selectedId?: string
  canLeave: boolean
  selectionScope: string
  expand?: () => void
  open: (cluster: TopicCluster) => void
  leave: () => void
  external: (cluster: TopicCluster) => void
  save: (cluster: TopicCluster) => void
  toggleRead: (cluster: TopicCluster) => void
}

function pulseRow(rail: HTMLElement, id: string | undefined): HTMLElement | null {
  const rows = rail.querySelectorAll<HTMLElement>(PULSE_KEY_ROW)
  return Array.from(rows).find((row) => row.dataset.pulseKeyRow === id) ?? null
}

export function usePulseRailKeyboard({ active, blocked, collapsed, items, selectedId, canLeave, selectionScope, expand, open, leave,
  external, save, toggleRead }: Options) {
  const windows = isWindowsEditorialMenu()
  const editorialOpen = useEditorialMenuOpen()
  const [cursor, setCursor] = useState<{ id: string; scope: string }>()
  const enteredRow = useRef<string | undefined>(undefined)
  const queuedCursor = useRef<{ id: string; scope: string } | undefined>(undefined)
  const focusFrame = useRef<number | undefined>(undefined)
  const cursorId = cursor?.scope === selectionScope && items.some(({ id }) => id === cursor.id) ? cursor.id : undefined

  function queueFocus(findElement: () => HTMLElement | null, fallback?: () => HTMLElement | null) {
    if (focusFrame.current !== undefined) window.cancelAnimationFrame(focusFrame.current)
    let attempts = 0
    const tryFocus = () => {
      const next = findElement()
      if (isReadingFlowVisible(next)) {
        next.focus({ preventScroll: true })
        focusFrame.current = undefined
      } else if (++attempts < 16) {
        focusFrame.current = window.requestAnimationFrame(tryFocus)
      } else {
        const other = fallback?.()
        if (other && isReadingFlowVisible(other)) other.focus({ preventScroll: true })
        focusFrame.current = undefined
      }
    }
    focusFrame.current = window.requestAnimationFrame(tryFocus)
  }

  function focusRow(id: string | undefined) {
    if (collapsed) expand?.()
    if (id) {
      const next = { id, scope: selectionScope }
      queuedCursor.current = next
      setCursor(next)
    }
    const rail = () => document.querySelector<HTMLElement>(PULSE_KEY_RAIL)
    queueFocus(() => {
      const currentRail = rail()
      return currentRail ? pulseRow(currentRail, id) : null
    }, rail)
  }

  function exitReading() {
    const original = enteredRow.current
    const row = items.find(({ id }) => id === original)?.id ?? selectedId
    enteredRow.current = undefined
    leave()
    focusRow(row)
  }

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (!active || !items.length) return
    const key = resolveReadingFlowKey(event, isReadingFlowGloballyBlocked(blocked || editorialOpen))
    if (!key || hasReadingFlowMenu()) return
    const target = getReadingFlowTarget(event)
    const row = target?.closest<HTMLElement>(PULSE_KEY_ROW)
    const reader = document.querySelector<HTMLElement>('[data-pulse-key-main] ' + READING_FLOW_ROOT)
    if (isReadingFlowInteractive(target) && !row && !reader?.contains(target)) return

    const pending = focusFrame.current !== undefined && queuedCursor.current?.scope === selectionScope
      ? queuedCursor.current.id : undefined
    const pivot = pending ?? row?.dataset.pulseKeyRow ?? cursorId ?? selectedId
    const index = items.findIndex(({ id }) => id === pivot)
    if (key === 'next' || key === 'prev') {
      const nextIndex = computeNextListIndex(index, items.length, key)
      const item = items[nextIndex]
      if (!item) return
      event.preventDefault()
      focusRow(item.id)
      return
    }
    if (key === 'escape') {
      if ((!isReadingFlowVisible(reader) && !canLeave) || row) return
      event.preventDefault()
      exitReading()
      return
    }
    const item = items[index < 0 ? 0 : index]
    if (!item) return
    if (key === 'open') {
      if (!item.sources[0] || (!row && (isReadingFlowInteractive(target) || reader?.contains(target)))) return
      event.preventDefault()
      enteredRow.current = item.id
      queuedCursor.current = undefined
      setCursor(undefined)
      open(item)
      queueFocus(() => {
        const activeRoot = document.querySelector<HTMLElement>('[data-pulse-key-main] ' + READING_FLOW_ROOT)
        return activeRoot?.dataset.r30ReadingSource === item.sources[0].id ? activeRoot : null
      })
      return
    }
    if (!row && isReadingFlowVisible(reader)) return
    if (key === 'external') {
      event.preventDefault()
      external(item)
    } else if (key === 'save') {
      event.preventDefault()
      save(item)
    } else if (key === 'read') {
      event.preventDefault()
      toggleRead(item)
    }
  })

  useEffect(() => {
    if (!windows || !active) return
    const onKey = (event: KeyboardEvent) => handleKey(event)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (focusFrame.current !== undefined) window.cancelAnimationFrame(focusFrame.current)
    }
  }, [active, windows])

  return { cursorId, clearCursor: () => { queuedCursor.current = undefined; setCursor(undefined) }, exitReading }
}
