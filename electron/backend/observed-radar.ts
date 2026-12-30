import type { DatabaseSync } from 'node:sqlite'
import type { BurstRadarItem, BurstRadarOptions, BurstRadarSnapshot } from '../../src/contracts/lifecycle'
import { withoutMergedTopics } from './merged-topics'
import { progressScope } from './progress'
import { buildRadarItem, computeLifecycleBadges, type TimelineSourceRow } from './lifecycle'

const hourFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function getObservedRadar(db: DatabaseSync, settings: unknown, input: BurstRadarOptions, now = Date.now()): BurstRadarSnapshot {
  const windowHours = Math.max(1, Math.min(72, Math.round(input.windowHours ?? 24)))
  const hour = 3_600_000
  const start = Math.floor(now / hour) * hour - (windowHours - 1) * hour
  const scope = progressScope(settings, { category: input.category }, false, db)
  const hourlyMatrix = Array.from({ length: windowHours }, (_, index) => {
    const at = new Date(start + index * hour)
    return { hourIso: at.toISOString(), hourLabel: hourFormat.format(at),
      newCount: 0, surgingCount: 0, crossPlatformCount: 0, intensity: 0 }
  })
  const events = db.prepare(`
    SELECT o.topic_id, o.kind, o.observed_at, MAX(o.rank_delta) AS delta
    FROM topic_observations o JOIN topics t ON t.id = o.topic_id
    WHERE o.observed_at BETWEEN ? AND ? AND o.kind IN ('discovered','surge','platform') AND ${scope.sql} AND ${withoutMergedTopics(db, 'o.topic_id')}
    GROUP BY o.topic_id, o.kind, o.observed_at
  `).all(new Date(start).toISOString(), new Date(now).toISOString(), ...scope.values)
  const topics = new Map<string, Map<string, number>>()
  const counted = new Set<string>()
  for (const event of events) {
    const id = String(event.topic_id)
    const kind = String(event.kind)
    const kinds = topics.get(id) ?? new Map<string, number>()
    kinds.set(kind, Math.max(kinds.get(kind) ?? 0, Number(event.delta ?? 0)))
    topics.set(id, kinds)
    const index = Math.floor((Date.parse(String(event.observed_at)) - start) / hour)
    const key = JSON.stringify([id, kind, index])
    const bucket = hourlyMatrix[index]
    if (!bucket || counted.has(key)) continue
    counted.add(key)
    if (kind === 'discovered') bucket.newCount++
    if (kind === 'surge') bucket.surgingCount++
    if (kind === 'platform') bucket.crossPlatformCount++
    bucket.intensity = Math.min(100, bucket.newCount * 12 + bucket.surgingCount * 18 + bucket.crossPlatformCount * 14)
  }
  const rows = db.prepare(`
    SELECT t.* FROM topics t WHERE t.id IN (SELECT value FROM json_each(?))
  `).all(JSON.stringify([...topics.keys()]))
  const sources = db.prepare(`
    SELECT s.* FROM topic_sources ts JOIN sources s ON s.id = ts.source_id
    WHERE ts.topic_id = ? AND EXISTS (
      SELECT 1 FROM topic_observations o JOIN topics t ON t.id = o.topic_id
      WHERE o.topic_id = ts.topic_id AND o.source_id = s.id AND ${scope.sql}
    )
  `)
  const items: BurstRadarItem[] = []
  for (const row of rows) {
    const id = String(row.id)
    const visibleSources = sources.all(id, ...scope.values) as unknown as TimelineSourceRow[]
    visibleSources.sort((a, b) => String(b.last_seen_at ?? b.first_seen_at ?? '').localeCompare(String(a.last_seen_at ?? a.first_seen_at ?? '')))
    const headline = visibleSources[0]?.title
    const item = buildRadarItem({ ...row, headline }, visibleSources, now)
    if (!item) continue
    const kinds = topics.get(id)
    const maxRankDelta = kinds?.get('surge') ?? 0
    const lifecycleBadges = computeLifecycleBadges({ firstSeenAt: item.firstSeenAt, rankDelta: maxRankDelta }, now)
    if (kinds?.has('platform') && !lifecycleBadges.includes('surging')) lifecycleBadges.push('surging')
    items.push({ ...item, maxRankDelta, lifecycleBadges })
  }
  const ofKind = (kind: string) => items.filter((item) => topics.get(item.topicId)?.has(kind))
  return {
    generatedAt: new Date(now).toISOString(), windowHours, hourlyMatrix,
    surgingTopics: ofKind('surge').sort((a, b) => b.maxRankDelta - a.maxRankDelta || b.heatIndex - a.heatIndex).slice(0, 10),
    newlyAppearedTopics: ofKind('discovered').sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt)).slice(0, 10),
    crossPlatformTopics: ofKind('platform').filter((item) => item.platformCount > 1).sort((a, b) => b.platformCount - a.platformCount || (a.spreadMinutes ?? 0) - (b.spreadMinutes ?? 0)).slice(0, 10),
    crossRegionLagTopics: ofKind('platform').filter((item) => item.crossRegionLagMinutes != null).sort((a, b) => (b.crossRegionLagMinutes ?? 0) - (a.crossRegionLagMinutes ?? 0)).slice(0, 10),
  }
}

