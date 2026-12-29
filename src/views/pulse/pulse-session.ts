import type { ListMeasurements } from '@/components/common/VirtualList'
import type { FrontPageLifecycleFilter, FrontPageRegionFilter, ReportDifference } from '@/contracts/front-page'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { ReadingResumeIntent } from '@/lib/continue-reading'
import { normalizeReadUrl } from '@/lib/read-state-keys'
import type { PulseSortMode } from './LiveWireRail'

export type PulseFrontMode = 'overview' | 'reading' | 'difference' | 'list'
export type PulseSession = {
  /** Category and network mode. Choosing another one starts a new list. */
  scope: string
  defaultSortMode: PulseSortMode
  overviewDefault: boolean
  sortMode: PulseSortMode
  subfilterId: string
  regionFilter: FrontPageRegionFilter
  lifecycleFilter: FrontPageLifecycleFilter
  unreadOnly: boolean
  pinnedReadId: string | null
  frontMode: PulseFrontMode
  differenceTarget: { topicId: string; difference: ReportDifference } | null
  openedTopic: TopicCluster | null
  readingSource: { clusterId: string; source: SourceItem } | null
}

/** Kept in memory only: leaving the page and coming back restores it, a restart does not. */
let saved: PulseSession | null = null
export const railScroll: { current: number; cache?: ListMeasurements } = { current: 0 }
export const overviewScroll = { current: 0 }
export const topicScroll = { current: 0 }
export const readerScroll: { current: ReadingResumeIntent | null } = { current: null }
export const readerTab: { current: string | null } = { current: null }

function clearPositions() {
  railScroll.current = 0
  railScroll.cache = undefined
  overviewScroll.current = 0
  topicScroll.current = 0
  readerScroll.current = null
  readerTab.current = null
}

/** The reader restores by exact offset; the ratio only has to sit inside the range it accepts. */
export function readerPosition(url: string, el: HTMLElement): ReadingResumeIntent | null {
  const normalizedUrl = normalizeReadUrl(url)
  if (!normalizedUrl || el.scrollTop <= 0) return null
  const ratio = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)
  return {
    nonce: 1,
    progress: {
      normalizedUrl, articleUrl: url, blockIndex: 0, scrollTop: el.scrollTop,
      scrollRatio: Math.min(0.9, Math.max(0.05, ratio)), updatedAt: new Date().toISOString(),
    },
  }
}

export function restorePulseSession({ scope, defaultSortMode, overviewDefault }:
  Pick<PulseSession, 'scope' | 'defaultSortMode' | 'overviewDefault'>): PulseSession {
  const kept = saved
  const sameScope = kept?.scope === scope
  if (!sameScope) clearPositions()
  const sameFront = sameScope && kept.overviewDefault === overviewDefault
  return {
    scope, defaultSortMode, overviewDefault,
    sortMode: kept?.defaultSortMode === defaultSortMode ? kept.sortMode : defaultSortMode,
    lifecycleFilter: kept?.lifecycleFilter ?? 'all',
    unreadOnly: kept?.unreadOnly ?? false,
    subfilterId: sameScope ? kept.subfilterId : 'all',
    regionFilter: sameScope ? kept.regionFilter : 'all',
    pinnedReadId: sameScope ? kept.pinnedReadId : null,
    frontMode: sameFront ? kept.frontMode : overviewDefault ? 'overview' : 'reading',
    differenceTarget: sameFront ? kept.differenceTarget : null,
    openedTopic: sameFront ? kept.openedTopic : null,
    readingSource: sameFront ? kept.readingSource : null,
  }
}

export function savePulseSession(next: PulseSession): void {
  if (saved && saved.scope !== next.scope) clearPositions()
  saved = next
}

export function resetPulseSession(): void {
  saved = null
  clearPositions()
}
