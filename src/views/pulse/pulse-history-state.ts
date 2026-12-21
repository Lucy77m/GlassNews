import type { BurstRadarSnapshot } from '@/contracts/lifecycle'
import type { TopicProgress, TrendSeries } from '@/contracts/progress'

/** A missing snapshot is not evidence of an empty radar. */
export function isBurstRadarHistoryEmpty(snapshot: BurstRadarSnapshot | null, maxIntensity: number) {
  if (!snapshot || maxIntensity) return false
  const { surgingTopics, newlyAppearedTopics, crossPlatformTopics, crossRegionLagTopics } = snapshot
  return [surgingTopics, newlyAppearedTopics, crossPlatformTopics, crossRegionLagTopics].every(items => items.length === 0)
}

export function shouldGuideProgress({ mode, loading, failed, selected, trend, excludedOnly, before, topicCount }: {
  mode: 'catch-up' | 'trend'
  loading: boolean
  failed: boolean
  selected?: TopicProgress
  trend?: TrendSeries
  excludedOnly: boolean
  before?: number
  topicCount: number
}) {
  if (loading || failed || selected) return false
  if (mode === 'catch-up') return !excludedOnly && !before && topicCount === 0
  return !!trend && !trend.buckets.some(bucket => bucket.observed &&
    (bucket.active > 0 || bucket.sources > 0 || bucket.failed > 0))
}
