import { useLayoutEffect, useState } from 'react'
import type { SettingsFocusAnchor } from '../../useSettingsFocusAnchor'
import type { SourcesGroupId } from './SourcesAccordionGroup'

const GROUP_ANCHORS: Record<SourcesGroupId, readonly string[]> = {
  discovery: ['sources-packs', 'sources-directory', 'sources-discovery'],
  platforms: ['sources-platforms', 'sources-custom', 'sources-keywords', 'sources-interests', 'sources-personal-curation'],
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

export function useSourcesAccordion(focusAnchor?: SettingsFocusAnchor) {
  const [openGroups, setOpenGroups] = useState<Record<SourcesGroupId, boolean>>({
    discovery: true,
    platforms: false,
    sync: false,
    health: false,
  })
  const toggleGroup = (id: SourcesGroupId) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  useLayoutEffect(() => {
    const group = groupForSourcesAnchor(focusAnchor?.anchor)
    if (!group) return
    setOpenGroups((prev) => (prev[group] ? prev : { ...prev, [group]: true }))
  }, [focusAnchor])

  return { openGroups, toggleGroup }
}
