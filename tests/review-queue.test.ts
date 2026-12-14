import { describe, expect, it } from 'vitest'
import type { PredictionCapsule } from '@/contracts/glassnews'
import {
  computeAccuracyStats,
  computeDueAtFromPreset,
  computeModelAccuracyStats,
  formatLocalDateKey,
  isReminderMuted,
  resolveReviewBucket,
  resumeCapsule,
  snoozeCapsule,
  sortCapsulesByUrgency,
} from '@/lib/review-queue'

const base: PredictionCapsule = {
  id: 'p',
  clusterId: 'cluster-open-model',
  clusterHeadline: '议题',
  originMode: 'debate',
  claim: '判断',
  checkCriteria: '标准',
  confidenceLabel: '中',
  createdAt: '2026-12-12T00:00:00.000Z',
  dueAt: '2026-12-13T05:00:00.000Z',
  status: 'pending',
}

describe('预测复盘队列', () => {
  const nowLocal = new Date(2026, 11, 13, 1, 30, 0)

  it('computes due presets including custom dates', () => {
    expect(computeDueAtFromPreset('24h', nowLocal)).toBe(
      new Date(nowLocal.getTime() + 24 * 3_600_000).toISOString(),
    )
    expect(computeDueAtFromPreset('7d', nowLocal)).toBe(
      new Date(nowLocal.getTime() + 7 * 24 * 3_600_000).toISOString(),
    )
    expect(computeDueAtFromPreset('30d', nowLocal)).toBe(
      new Date(nowLocal.getTime() + 30 * 24 * 3_600_000).toISOString(),
    )
    const customTarget = '2026-12-25T10:00:00.000Z'
    expect(computeDueAtFromPreset('custom', nowLocal, customTarget)).toBe(customTarget)
  })

  it('uses local natural-day boundaries accurately even near midnight', () => {
    const yesterdayLate = new Date(2026, 11, 12, 23, 30, 0).toISOString()
    const todaySameDay = new Date(2026, 11, 13, 22, 0, 0).toISOString()
    const tomorrowMorning = new Date(2026, 11, 14, 9, 0, 0).toISOString()

    expect(resolveReviewBucket({ ...base, dueAt: yesterdayLate }, nowLocal)).toBe('overdue')
    expect(resolveReviewBucket({ ...base, dueAt: todaySameDay }, nowLocal)).toBe('due_today')
    expect(resolveReviewBucket({ ...base, dueAt: tomorrowMorning }, nowLocal)).toBe('upcoming')

    const snoozed = snoozeCapsule(base, 2, nowLocal)
    expect(resolveReviewBucket(snoozed, nowLocal)).toBe('snoozed')
    const resumed = resumeCapsule(snoozed)
    expect(resumed.snoozedUntil).toBeUndefined()
  })

  it('sorts by urgency and verified recency', () => {
    const yesterdayLate = new Date(2026, 11, 12, 12, 0, 0).toISOString()
    const todayEvening = new Date(2026, 11, 13, 18, 0, 0).toISOString()
    const tomorrow = new Date(2026, 11, 15, 0, 0, 0).toISOString()

    const items: PredictionCapsule[] = [
      { ...base, id: 'upcoming', dueAt: tomorrow },
      { ...base, id: 'overdue', dueAt: yesterdayLate },
      { ...base, id: 'today', dueAt: todayEvening },
      { ...base, id: 'snoozed', dueAt: yesterdayLate, snoozedUntil: tomorrow },
      { ...base, id: 'verified', status: 'verified_true', verifiedAt: todayEvening },
      { ...base, id: 'unclear', status: 'verified_unclear', verifiedAt: tomorrow },
    ]
    expect(sortCapsulesByUrgency(items, nowLocal).map((item) => item.id)).toEqual([
      'overdue',
      'today',
      'upcoming',
      'snoozed',
      'verified',
      'unclear',
    ])
  })

  it('excludes unable-to-judge from both overall and per-model accuracy denominators', () => {
    const capsulesList: PredictionCapsule[] = [
      { ...base, id: 'true', modelUsed: 'Model-A', status: 'verified_true' },
      { ...base, id: 'partial', modelUsed: 'Model-A', status: 'verified_partial' },
      { ...base, id: 'unclear-a', modelUsed: 'Model-A', status: 'verified_unclear' },
      { ...base, id: 'unclear-b', modelUsed: 'Model-B', status: 'verified_unclear' },
    ]
    const stats = computeAccuracyStats(capsulesList)
    expect(stats.unclearCount).toBe(2)
    expect(stats.scorableCount).toBe(2)
    expect(stats.hitRatePct).toBe(75)

    const byModel = computeModelAccuracyStats(capsulesList)
    const modelA = byModel.find((item) => item.modelUsed === 'Model-A')
    const modelB = byModel.find((item) => item.modelUsed === 'Model-B')
    expect(modelA?.scorableCount).toBe(2)
    expect(modelA?.unclearCount).toBe(1)
    expect(modelA?.hitRatePct).toBe(75)
    expect(modelB?.scorableCount).toBe(0)
    expect(modelB?.unclearCount).toBe(1)
    expect(modelB?.hitRatePct).toBeNull()
  })

  it('checks reminder mute windows and local date keys cleanly', () => {
    expect(formatLocalDateKey(new Date(2026, 11, 13, 4, 15, 0))).toBe('2026-12-13')
    expect(isReminderMuted('', nowLocal)).toBe(false)
    expect(isReminderMuted('not-a-date', nowLocal)).toBe(false)
    expect(
      isReminderMuted(new Date(nowLocal.getTime() - 60_000).toISOString(), nowLocal),
    ).toBe(false)
    expect(
      isReminderMuted(new Date(nowLocal.getTime() + 60_000).toISOString(), nowLocal),
    ).toBe(true)
  })
})
