import type { CapsuleStatus, PredictionCapsule } from '@/contracts/glassnews'
import type { ReviewQueueBucket } from '@/contracts/workspace'
import { tr } from '@/i18n/runtime'

export type ReviewDuePresetId = '24h' | '72h' | '7d' | '30d' | 'custom'

function asDate(value: string | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function computeDueAtFromPreset(preset: ReviewDuePresetId, now = new Date(), customValue?: string): string {
  if (preset === 'custom') {
    const custom = customValue ? asDate(customValue) : null
    if (!custom) throw new Error(tr('common.pleaseSelectAValidExpiry'))
    return custom.toISOString()
  }
  const hours: Record<Exclude<ReviewDuePresetId, 'custom'>, number> = { '24h': 24, '72h': 72, '7d': 24 * 7, '30d': 24 * 30 }
  return new Date(now.getTime() + hours[preset] * 3_600_000).toISOString()
}

function startOfLocalDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

function endOfLocalDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
}

export function formatLocalDateKey(now = new Date()): string {
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function isReminderMuted(mutedUntil: string, now = new Date()): boolean {
  if (!mutedUntil || !mutedUntil.trim()) return false
  const ts = Date.parse(mutedUntil)
  return !Number.isNaN(ts) && ts > now.getTime()
}

export function resolveReviewBucket(capsule: PredictionCapsule, now = new Date()): ReviewQueueBucket {
  // A verified/unclear capsule is settled regardless of a malformed dueAt —
  // check status first so already-reviewed records never fall into invalid_date.
  if (capsule.status === 'verified_unclear') return 'unclear'
  if (capsule.status !== 'pending') return 'verified'
  if (!asDate(capsule.dueAt)) return 'invalid_date'
  const snoozedUntil = capsule.snoozedUntil ? asDate(capsule.snoozedUntil) : null
  if (snoozedUntil && snoozedUntil > now) return 'snoozed'
  const dueAt = asDate(capsule.dueAt)!
  if (dueAt < startOfLocalDay(now)) return 'overdue'
  if (dueAt < endOfLocalDay(now)) return 'due_today'
  return 'upcoming'
}

const BUCKET_ORDER: ReviewQueueBucket[] = ['overdue', 'due_today', 'upcoming', 'snoozed', 'verified', 'unclear', 'invalid_date']

export function sortCapsulesByUrgency(capsules: PredictionCapsule[], now = new Date()): PredictionCapsule[] {
  return [...capsules].sort((a, b) => {
    const aBucket = resolveReviewBucket(a, now)
    const bBucket = resolveReviewBucket(b, now)
    const bucketDelta = BUCKET_ORDER.indexOf(aBucket) - BUCKET_ORDER.indexOf(bBucket)
    if (bucketDelta) return bucketDelta
    if (aBucket === 'verified' || aBucket === 'unclear') {
      return safeTimestamp(b.verifiedAt ?? b.createdAt, 0) - safeTimestamp(a.verifiedAt ?? a.createdAt, 0) || a.id.localeCompare(b.id)
    }
    return safeTimestamp(a.dueAt) - safeTimestamp(b.dueAt) || a.id.localeCompare(b.id)
  })
}

function safeTimestamp(value: string, fallback = Number.MAX_SAFE_INTEGER): number {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : fallback
}

export function snoozeCapsule(capsule: PredictionCapsule, days: number, now = new Date()): PredictionCapsule {
  const duration = Math.max(1, Math.floor(days)) * 24 * 3_600_000
  return { ...capsule, snoozedUntil: new Date(now.getTime() + duration).toISOString() }
}

export function resumeCapsule(capsule: PredictionCapsule): PredictionCapsule {
  const { snoozedUntil: _snoozedUntil, ...rest } = capsule
  return rest
}

export interface AccuracyStats {
  scorableCount: number
  unclearCount: number
  trueCount: number
  partialCount: number
  reversedCount: number
  hitRatePct: number | null
}

function scoreStatus(status: CapsuleStatus): number | null {
  if (status === 'verified_true') return 100
  if (status === 'verified_partial') return 50
  if (status === 'verified_reversed') return 0
  return null
}

export function computeAccuracyStats(capsules: PredictionCapsule[]): AccuracyStats {
  const trueCount = capsules.filter((capsule) => capsule.status === 'verified_true').length
  const partialCount = capsules.filter((capsule) => capsule.status === 'verified_partial').length
  const reversedCount = capsules.filter((capsule) => capsule.status === 'verified_reversed').length
  const unclearCount = capsules.filter((capsule) => capsule.status === 'verified_unclear').length
  const scorableCount = trueCount + partialCount + reversedCount
  const scoreSum = capsules.reduce((sum, capsule) => sum + (scoreStatus(capsule.status) ?? 0), 0)
  return {
    scorableCount,
    unclearCount,
    trueCount,
    partialCount,
    reversedCount,
    hitRatePct: scorableCount ? Math.round(scoreSum / scorableCount) : null,
  }
}

export interface ModelAccuracyStats extends AccuracyStats {
  modelUsed: string
}

export function computeModelAccuracyStats(capsules: PredictionCapsule[]): ModelAccuracyStats[] {
  const byModel = new Map<string, PredictionCapsule[]>()
  capsules.forEach((capsule) => {
    const model = capsule.modelUsed ?? tr('common.localWorkbench')
    byModel.set(model, [...(byModel.get(model) ?? []), capsule])
  })
  return [...byModel.entries()].map(([modelUsed, items]) => ({ modelUsed, ...computeAccuracyStats(items) }))
}
