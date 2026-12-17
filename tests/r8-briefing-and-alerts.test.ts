import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => join(tmpdir(), 'glassnews-r8-wave4-test'),
  },
}))

import {
  clearAllAlerts,
  dismissAlertItem,
  evaluatePostSyncAlerts,
  isWithinQuietHours,
  listRecentAlerts,
  resetAlertStateForTests,
  type AlertEvaluationSettings,
} from '../electron/backend/alerts'
import {
  generateDailyBriefing,
  getDailyBriefing,
  listDailyBriefings,
  saveBriefingAiLead,
} from '../electron/backend/briefing'
import { migrateDatabase } from '../electron/backend/database'

function createSeededDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (v) => String(v).toLowerCase())
  migrateDatabase(db)

  const nowIso = '2026-04-17T08:15:00.000Z'
  db.prepare(
    `INSERT INTO topics (id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
  ).run('t-ai-1', '开源推理模型突破新基准', '摘要', 'ai', '["AI"]', 95, 12, '均衡', '[1,2,3]', nowIso, 'ai')

  db.prepare(
    `INSERT INTO sources (id, url, platform, region, detected_lang, title, excerpt, author_handle, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, source_label)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    's-1',
    'https://example.com/model-bench',
    'hn',
    'global',
    'zh',
    'DeepSeek 与开源推理模型最新实测',
    '性能大幅提升',
    null,
    nowIso,
    nowIso,
    90,
    'neutral',
    'hash-s-1',
    '{}',
    'Hacker News',
  )

  db.prepare('INSERT INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run('t-ai-1', 's-1')

  db.prepare(
    `INSERT INTO topic_changes (id, topic_id, from_snapshot_id, to_snapshot_id, kind, summary, before_value, after_value, magnitude, direction, source_ids_json, evidence_quality, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('chg-1', 't-ai-1', 'snap-1', 'snap-2', 'heat', '热度上涨 25%', '70', '95', 25, 'up', '["s-1"]', 'high', nowIso)

  db.prepare(
    `INSERT INTO github_tracked_repos (key, repo_json, tags_json, note, release_ids_json, unread_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    'vercel/next.js',
    JSON.stringify({ name: 'vercel/next.js', url: 'https://github.com/vercel/next.js' }),
    '["frontend"]',
    '',
    '["rel-1"]',
    JSON.stringify([
      {
        id: 'v16.0.0',
        title: 'Next.js 16',
        url: 'https://github.com/vercel/next.js/releases/tag/v16.0.0',
        date: nowIso,
        notes: 'Major release',
      },
    ]),
  )

  return db
}

const baseSettings: AlertEvaluationSettings = {
  boostKeywords: ['DeepSeek'],
  trackedTopicIds: ['t-ai-1'],
  reminders: {
    desktopNotifications: true,
    mutedUntil: '',
    boostKeywordAlerts: true,
    watchedTopicAlerts: true,
    githubReleaseAlerts: true,
    dailyBriefingAlerts: true,
    quietHoursEnabled: true,
    quietHoursStart: '22:00',
    quietHoursEnd: '08:00',
  },
  briefing: {
    enabled: true,
    scheduleTime: '08:00',
    maxTopics: 8,
    autoOfflineOnGenerate: false,
  },
}

beforeEach(() => {
  resetAlertStateForTests()
})

describe('R8 Wave 4: Daily Briefing deterministic aggregation & persistence', () => {
  it('generates and persists a Zero-AI daily briefing with all 4 sections', () => {
    const db = createSeededDb()
    const now = new Date('2026-04-17T08:30:00.000Z')
    const briefing = generateDailyBriefing(
      {
        dateKey: '2026-04-17',
        sinceAt: '2026-04-16T08:30:00.000Z',
        boostKeywords: ['DeepSeek'],
        trackedTopicIds: ['t-ai-1'],
        now,
      },
      db,
    )

    expect(briefing.id).toBe('briefing:2026-04-17')
    expect(briefing.topTopics).toHaveLength(1)
    expect(briefing.keywordHits).toHaveLength(1)
    expect(briefing.keywordHits[0]!.keyword).toBe('DeepSeek')
    expect(briefing.watchedUpdates).toHaveLength(1)
    expect(briefing.githubReleases).toHaveLength(1)
    expect(briefing.totalItems).toBe(4)
    expect(briefing.leadSummary).toContain('开源推理模型突破新基准')

    const fetched = getDailyBriefing('2026-04-17', db)
    expect(fetched?.id).toBe('briefing:2026-04-17')

    const updated = saveBriefingAiLead('2026-04-17', 'AI 润色导语示例', db)
    expect(updated?.aiPolishedLead).toBe('AI 润色导语示例')

    const summaries = listDailyBriefings(10, db)
    expect(summaries).toHaveLength(1)
    expect(summaries[0]!.hasAiLead).toBe(true)
  })

  it('reads tracked topics from workspace_state.trackings when trackedTopicIds is omitted', () => {
    const db = createSeededDb()
    const nowIso = '2026-04-17T08:20:00.000Z'
    db.prepare(
      `INSERT INTO topics (id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
    ).run('t-untracked', '未追踪话题', '摘要', 'ai', '[]', 50, 5, '均衡', '[1]', nowIso, 'ai')
    db.prepare(
      `INSERT INTO topic_changes (id, topic_id, from_snapshot_id, to_snapshot_id, kind, summary, before_value, after_value, magnitude, direction, source_ids_json, evidence_quality, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('chg-untracked', 't-untracked', 'snap-1', 'snap-2', 'heat', '热度上涨 10%', '40', '50', 10, 'up', '[]', 'medium', nowIso)

    db.prepare(`INSERT INTO workspace_state (id, payload, updated_at) VALUES (1, ?, ?)`).run(
      JSON.stringify({
        trackings: {
          't-ai-1': { topicId: 't-ai-1', status: 'watching', pinned: false },
          't-untracked': { topicId: 't-untracked', status: 'untracked', pinned: false },
        },
      }),
      nowIso,
    )

    const briefing = generateDailyBriefing(
      {
        dateKey: '2026-04-17',
        sinceAt: '2026-04-16T08:00:00.000Z',
        now: new Date('2026-04-17T08:30:00.000Z'),
      },
      db,
    )

    expect(briefing.watchedUpdates.map((u) => u.topicId)).toEqual(['t-ai-1'])
  })
})

describe('R8 Wave 4: Quiet hours & post-sync lightweight alerts', () => {
  it('handles overnight and same-day quiet-hours windows accurately', () => {
    const night = new Date(2026, 3, 17, 23, 15)
    const earlyMorning = new Date(2026, 3, 17, 7, 45)
    const daytime = new Date(2026, 3, 17, 10, 0)
    expect(isWithinQuietHours(night, true, '22:00', '08:00')).toBe(true)
    expect(isWithinQuietHours(earlyMorning, true, '22:00', '08:00')).toBe(true)
    expect(isWithinQuietHours(daytime, true, '22:00', '08:00')).toBe(false)
    expect(isWithinQuietHours(night, false, '22:00', '08:00')).toBe(false)

    const noon = new Date(2026, 3, 17, 13, 30)
    expect(isWithinQuietHours(noon, true, '13:00', '14:00')).toBe(true)
    expect(isWithinQuietHours(daytime, true, '13:00', '14:00')).toBe(false)
  })

  it('merges multi-rule hits into one batch, deduplicates repeated runs, and respects quiet hours', () => {
    const db = createSeededDb()
    const morning = new Date(2026, 3, 17, 9, 0)
    db.prepare('UPDATE topic_changes SET created_at = ?').run(new Date(morning.getTime() - 60_000).toISOString())
    const first = evaluatePostSyncAlerts(baseSettings, {
      sinceAt: '2026-04-16T08:00:00.000Z',
      now: morning,
      db,
    })

    expect(first.generatedBriefingDateKey).toBe('2026-04-17')
    expect(first.batch).not.toBeNull()
    expect(first.batch!.items).toHaveLength(4)
    expect(first.shouldNotifyDesktop).toBe(true)
    expect(listRecentAlerts()).toHaveLength(4)

    // Second run with same data produces zero duplicate alerts
    const second = evaluatePostSyncAlerts(baseSettings, {
      sinceAt: '2026-04-16T08:00:00.000Z',
      now: morning,
      db,
    })
    expect(second.batch).toBeNull()
    expect(second.shouldNotifyDesktop).toBe(false)

    // Dismiss & clear
    const firstId = first.batch!.items[0]!.id
    expect(dismissAlertItem(firstId)).toHaveLength(3)
    clearAllAlerts()
    expect(listRecentAlerts()).toHaveLength(0)
  })

  it('suppresses desktop notifications during quiet hours while still recording in-app alerts', () => {
    const db = createSeededDb()
    const lateNight = new Date(2026, 3, 17, 23, 0)
    const outcome = evaluatePostSyncAlerts(baseSettings, {
      sinceAt: '2026-04-16T08:00:00.000Z',
      now: lateNight,
      db,
    })
    expect(outcome.batch).not.toBeNull()
    expect(outcome.shouldNotifyDesktop).toBe(false)
  })

  it('continues emitting new keyword alerts after today briefing is already generated and includes platform metadata', () => {
    const db = createSeededDb()
    const morning = new Date(2026, 3, 17, 9, 0)
    const first = evaluatePostSyncAlerts(baseSettings, {
      sinceAt: '2026-04-16T08:00:00.000Z',
      now: morning,
      db,
    })
    expect(first.generatedBriefingDateKey).toBe('2026-04-17')

    const laterIso = '2026-04-17T10:15:00.000Z'
    db.prepare(
      `INSERT INTO sources (id, url, platform, region, detected_lang, title, excerpt, author_handle, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, source_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      's-later',
      'https://example.com/deepseek-v4-flash',
      'rss',
      'global',
      'zh',
      'DeepSeek 晚间快讯：新推理内核上线',
      '延迟进一步降低',
      null,
      laterIso,
      laterIso,
      92,
      'neutral',
      'hash-s-later',
      '{}',
      'AI Daily',
    )

    const second = evaluatePostSyncAlerts(baseSettings, {
      sinceAt: '2026-04-17T09:00:00.000Z',
      now: new Date(2026, 3, 17, 10, 30),
      db,
    })
    expect(second.generatedBriefingDateKey).toBeUndefined()
    expect(second.batch).not.toBeNull()
    const kwAlert = second.batch!.items.find(
      (item) => item.kind === 'boost-keyword' && item.targetUrl === 'https://example.com/deepseek-v4-flash',
    )
    expect(kwAlert).toBeDefined()
    expect(kwAlert?.targetPlatform).toBe('rss')
    expect(kwAlert?.targetSourceLabel).toBe('AI Daily')
  })
})
