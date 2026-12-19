import { formatWeekKey } from '@/core'
import type { MobileReportRevisionRow, MobileSourceRow } from '@/mobile/storage'

export interface BriefingWindow {
  start: number
  end: number
  asOf: number
}

export function localBriefingDay(now: Date): BriefingWindow {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const next = new Date(start)
  next.setDate(next.getDate() + 1)
  return { start: start.getTime(), end: next.getTime(), asOf: now.getTime() }
}

export function localBriefingWeek(weekKey: string | undefined, now: Date): BriefingWindow & { weekKey: string } {
  const current = formatWeekKey(now)
  const requested = weekKey?.trim() || current
  const match = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/.exec(requested) ?? /^(\d{4})-W(\d{2})$/.exec(current)!
  const january4 = new Date(Number(match[1]), 0, 4)
  const weekday = january4.getDay() || 7
  const monday = new Date(january4)
  monday.setDate(january4.getDate() - weekday + 1 + (Number(match[2]) - 1) * 7)
  const next = new Date(monday)
  next.setDate(next.getDate() + 7)
  return { weekKey: formatWeekKey(monday), start: monday.getTime(), end: next.getTime(), asOf: now.getTime() }
}

export function isInBriefingWindow(iso: string | null, window: BriefingWindow): boolean {
  const stamp = iso ? Date.parse(iso) : NaN
  return stamp >= window.start && stamp < window.end && stamp <= window.asOf
}

/** Unknown publication time: a repeat crawl is not another first observation. */
export function sourceBriefingTimes(revisions: MobileReportRevisionRow[]): (source: MobileSourceRow) => string {
  const earliest = new Map<string, string>()
  for (const revision of revisions) {
    const observed = Date.parse(revision.observed_at)
    if (!Number.isFinite(observed)) continue
    const prior = earliest.get(revision.source_id)
    if (!prior || observed < Date.parse(prior)) earliest.set(revision.source_id, revision.observed_at)
  }
  return (source) => {
    const declared = source.time_basis === 'published' ? source.published_at
      : source.time_basis === 'source_updated' ? source.source_updated_at : null
    if (declared && Number.isFinite(Date.parse(declared))) return declared
    const first = earliest.get(source.id)
    if (first && !(Date.parse(source.captured_at) < Date.parse(first))) return first
    return source.captured_at
  }
}

/** Require an actual prior content hash from the same source, not a first crawl or timestamp change. */
export function provenBriefingUpdates(
  revisions: MobileReportRevisionRow[],
  window: BriefingWindow,
): Map<string, string> {
  const ordered = revisions
    .filter((row) => row.content_hash && Number.isFinite(Date.parse(row.observed_at)))
    .sort((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at) || a.id - b.id)
  const priorBySource = new Map<string, MobileReportRevisionRow>()
  const latestByTopic = new Map<string, string>()
  for (const row of ordered) {
    const prev = priorBySource.get(row.source_id)
    priorBySource.set(row.source_id, row)
    if (!prev || prev.content_hash === row.content_hash || Date.parse(prev.observed_at) >= Date.parse(row.observed_at)) continue
    if (isInBriefingWindow(row.observed_at, window)) latestByTopic.set(row.topic_id, row.observed_at)
  }
  return latestByTopic
}
