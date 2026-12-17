import { useEffect, useRef, useState } from 'react'
import type { SourcesGroupId } from './SourcesAccordionGroup'

export interface SourcesFocusAnchor {
  anchor?: string
  entryId: string
  nonce: number
}

const GROUP_ANCHORS: Record<SourcesGroupId, readonly string[]> = {
  discovery: ['sources-packs', 'sources-directory', 'sources-discovery'],
  platforms: ['sources-platforms'],
  sync: ['sources-sync', 'sources-github-pat', 'sources-web-watch', 'sources-search-watch'],
  health: ['sources-health'],
}

const GROUP_IDS: SourcesGroupId[] = ['discovery', 'platforms', 'sync', 'health']

export function groupForSourcesAnchor(anchor: string | undefined): SourcesGroupId | null {
  if (!anchor) return null
  for (const id of GROUP_IDS) {
    if (GROUP_ANCHORS[id].includes(anchor)) return id
  }
  return null
}

export function useSourcesAccordion(focusAnchor?: SourcesFocusAnchor) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [openGroups, setOpenGroups] = useState<Record<SourcesGroupId, boolean>>({
    discovery: true,
    platforms: false,
    sync: false,
    health: false,
  })
  const toggleGroup = (id: SourcesGroupId) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  useEffect(() => {
    const anchor = focusAnchor?.anchor
    const group = groupForSourcesAnchor(anchor)
    if (!anchor || !group) return
    setOpenGroups((prev) => (prev[group] ? prev : { ...prev, [group]: true }))
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      const el = rootRef.current?.querySelector<HTMLElement>(`[data-settings-anchor="${anchor}"]`)
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      if (typeof el.animate === 'function') {
        el.animate(
          [
            { outline: '2px solid transparent', outlineOffset: '2px' },
            { outline: '2px solid var(--accent)', outlineOffset: '2px' },
            { outline: '2px solid transparent', outlineOffset: '2px' },
          ],
          { duration: 1600, easing: 'ease-out' },
        )
      }
    }, 90)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [focusAnchor, focusAnchor?.anchor, focusAnchor?.nonce])

  return { rootRef, openGroups, toggleGroup }
}
