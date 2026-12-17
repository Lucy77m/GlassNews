import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.mock('electron', () => ({
  app: { getPath: () => mkdtempSync(join(tmpdir(), 'gn-r15-lifecycle-')) },
  dialog: {},
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { migrateDatabase } from '../electron/backend/database'
import {
  captureAdapterBoard,
  computeClusterLifecycleBadges,
  computeLifecycleBadges,
  getBurstRadarSnapshot,
  getSourceRankHistory,
  getTopicSpreadTimeline,
  recordAdapterBoardObservation,
} from '../electron/backend/lifecycle'
import { pruneExpiredData } from '../electron/backend/storage-maintenance'

let db: DatabaseSync

function insertTopic(db: DatabaseSync, id: string, opts: {
  headline?: string
  category?: string
  heat?: number
  updatedAt?: string
} = {}) {
  db.prepare(
    `INSERT INTO topics (id, headline, neutral_summary, category, tags_json, heat_index,
       temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
     VALUES (?, ?, ?, ?, '[]', ?, 0, '', '[]', ?)`,
  ).run(
    id,
    opts.headline ?? `议题 ${id}`,
    '摘要',
    opts.category ?? 'tech',
    opts.heat ?? 50,
    opts.updatedAt ?? new Date().toISOString(),
  )
}

function insertSource(db: DatabaseSync, opts: {
  id: string
  topicId?: string
  platform?: string
  sourceLabel?: string
  region?: string
  detectedLang?: string
  title?: string
  url?: string
  rank?: number | null
  heatRaw?: string
  engagement?: number
  firstSeenAt?: string | null
  lastSeenAt?: string | null
  consecutiveRuns?: number
  bestRank?: number | null
  prevRank?: number | null
  rankDelta?: number | null
}) {
  db.prepare(
    `INSERT INTO sources (id, url, platform, region, detected_lang, title, excerpt,
       published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload,
       source_label, source_rank, heat_raw, first_seen_at, last_seen_at, consecutive_runs,
       best_rank, prev_rank, rank_delta)
     VALUES (?, ?, ?, ?, ?, ?, '摘录', ?, ?, ?, 'neutral', ?, '{}', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    opts.id,
    opts.url ?? `https://example.org/${opts.id}`,
    opts.platform ?? 'weibo',
    opts.region ?? 'cn',
    opts.detectedLang ?? 'zh',
    opts.title ?? `标题 ${opts.id}`,
    opts.firstSeenAt ?? new Date().toISOString(),
    opts.firstSeenAt ?? new Date().toISOString(),
    opts.engagement ?? 10,
    `hash-${opts.id}`,
    opts.sourceLabel ?? null,
    opts.rank ?? null,
    opts.heatRaw ?? null,
    opts.firstSeenAt ?? null,
    opts.lastSeenAt ?? opts.firstSeenAt ?? null,
    opts.consecutiveRuns ?? 1,
    opts.bestRank ?? opts.rank ?? null,
    opts.prevRank ?? null,
    opts.rankDelta ?? null,
  )
  if (opts.topicId) {
    db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(opts.topicId, opts.id)
  }
}

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON;')
  migrateDatabase(db)
})

afterEach(() => {
  db.close()
})

describe('SQLite v13 → v14 增量迁移', () => {
  it('upgrades a real v13 shaped database idempotently and backfills lifecycle columns', () => {
    const legacy = new DatabaseSync(':memory:')
    migrateDatabase(legacy)
    // 拆回 v13 形态：删除 v14 表与增量列并回退版本号
    legacy.exec(`
      DROP TABLE source_rank_history;
      DROP TABLE rule_matches;
      DROP TABLE webhook_deliveries;
      ALTER TABLE sources DROP COLUMN first_seen_at;
      ALTER TABLE sources DROP COLUMN last_seen_at;
      ALTER TABLE sources DROP COLUMN consecutive_runs;
      ALTER TABLE sources DROP COLUMN best_rank;
      ALTER TABLE sources DROP COLUMN prev_rank;
      ALTER TABLE sources DROP COLUMN rank_delta;
      UPDATE schema_meta SET value = '13' WHERE key = 'version';
    `)
    legacy.prepare(
      `INSERT INTO sources (id, url, platform, region, detected_lang, title, excerpt,
         published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, source_rank)
       VALUES ('legacy-1','https://example.org/legacy','weibo','cn','zh','存量标题','摘录',
         '2026-12-10T00:00:00.000Z','2026-12-10T00:00:00.000Z',20,'neutral','hash-legacy','{}',7)`,
    ).run()

    migrateDatabase(legacy)
    const columns = legacy.prepare('PRAGMA table_info(sources)').all().map((row) => String(row.name))
    for (const column of ['first_seen_at', 'last_seen_at', 'consecutive_runs', 'best_rank', 'prev_rank', 'rank_delta']) {
      expect(columns).toContain(column)
    }
    const tables = legacy
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((row) => String(row.name))
    expect(tables).toEqual(expect.arrayContaining(['source_rank_history', 'rule_matches', 'webhook_deliveries']))
    expect(legacy.prepare("SELECT value FROM schema_meta WHERE key='version'").get()).toEqual({ value: '19' })
    const row = legacy.prepare("SELECT first_seen_at, last_seen_at, best_rank, consecutive_runs FROM sources WHERE id='legacy-1'").get() as Record<string, unknown>
    expect(row.first_seen_at).toBe('2026-12-10T00:00:00.000Z')
    expect(row.last_seen_at).toBe('2026-12-10T00:00:00.000Z')
    expect(Number(row.best_rank)).toBe(7)
    expect(Number(row.consecutive_runs)).toBe(1)

    // 幂等：再次运行不损毁数据
    migrateDatabase(legacy)
    expect(legacy.prepare("SELECT value FROM schema_meta WHERE key='version'").get()).toEqual({ value: '19' })
    expect(legacy.prepare("SELECT COUNT(*) AS n FROM sources WHERE id='legacy-1'").get()).toEqual({ n: 1 })
    legacy.close()
  })
})

describe('热点生命周期追踪', () => {
  it('tracks consecutive runs, rank delta, best rank and resets after leaving the board', () => {
    insertTopic(db, 'topic-a')
    insertSource(db, { id: 'src-a', topicId: 'topic-a', rank: 8, firstSeenAt: null, lastSeenAt: null, consecutiveRuns: 1, bestRank: null })
    insertSource(db, { id: 'src-b', topicId: 'topic-a', rank: 12, firstSeenAt: null, lastSeenAt: null, consecutiveRuns: 1, bestRank: null })

    // 第 1 轮
    const t1 = '2026-12-16T01:00:00.000Z'
    recordAdapterBoardObservation(db, 'weibo', [
      { sourceId: 'src-a', rank: 8, engagementScore: 88 },
      { sourceId: 'src-b', rank: 12, engagementScore: 50 },
    ], 'b1', t1, new Map())
    const firstA = db.prepare("SELECT * FROM sources WHERE id='src-a'").get() as Record<string, unknown>
    expect(Number(firstA.consecutive_runs)).toBe(1)
    expect(firstA.prev_rank).toBeNull()
    expect(firstA.rank_delta).toBeNull()
    expect(Number(firstA.best_rank)).toBe(8)
    expect(firstA.first_seen_at).toBe(t1)
    expect(firstA.last_seen_at).toBe(t1)

    // 用第 1 轮榜单模拟 current_board，并更新 source_rank（模拟 saveSource 已写入新排名）
    db.exec("DELETE FROM current_board WHERE platform='weibo'")
    db.prepare("INSERT INTO current_board VALUES ('weibo','src-a','b1'),('weibo','src-b','b1')").run()
    const previous = captureAdapterBoard(db, 'weibo')
    expect(previous.get('src-a')?.rank).toBe(8)
    expect(previous.get('src-b')?.rank).toBe(12)

    // 第 2 轮：A 从 #8 升至 #2（+6 飙升），B 不变，C 新上榜
    const t2 = '2026-12-16T01:20:00.000Z'
    insertSource(db, { id: 'src-c', topicId: 'topic-a', rank: 5, firstSeenAt: null, lastSeenAt: null, consecutiveRuns: 1, bestRank: null })
    db.prepare("UPDATE sources SET source_rank=2 WHERE id='src-a'").run()
    recordAdapterBoardObservation(db, 'weibo', [
      { sourceId: 'src-a', rank: 2, engagementScore: 95 },
      { sourceId: 'src-b', rank: 12, engagementScore: 52 },
      { sourceId: 'src-c', rank: 5, engagementScore: 60 },
    ], 'b2', t2, previous)
    const secondA = db.prepare("SELECT * FROM sources WHERE id='src-a'").get() as Record<string, unknown>
    expect(Number(secondA.consecutive_runs)).toBe(2)
    expect(Number(secondA.prev_rank)).toBe(8)
    expect(Number(secondA.rank_delta)).toBe(6)
    expect(Number(secondA.best_rank)).toBe(2)
    expect(Number(secondA.first_seen_at === t1)).toBe(1)
    const secondB = db.prepare("SELECT * FROM sources WHERE id='src-b'").get() as Record<string, unknown>
    expect(Number(secondB.consecutive_runs)).toBe(2)
    expect(Number(secondB.rank_delta)).toBe(0)
    const secondC = db.prepare("SELECT * FROM sources WHERE id='src-c'").get() as Record<string, unknown>
    expect(Number(secondC.consecutive_runs)).toBe(1)
    expect(secondC.rank_delta).toBeNull()
    expect(secondC.prev_rank).toBeNull()

    // 第 3 轮：A 离榜（不在 previous 中），第 4 轮重登 → 连榜重置为 1 且 rank_delta 为 null
    db.exec("DELETE FROM current_board WHERE platform='weibo'")
    db.prepare("INSERT INTO current_board VALUES ('weibo','src-a','b2'),('weibo','src-b','b2'),('weibo','src-c','b2')").run()
    const round3Prev = captureAdapterBoard(db, 'weibo')
    const t3 = '2026-12-16T01:40:00.000Z'
    recordAdapterBoardObservation(db, 'weibo', [
      { sourceId: 'src-b', rank: 10, engagementScore: 55 },
    ], 'b3', t3, round3Prev)
    // A 离榜后不带 previous 重新上榜
    db.prepare("UPDATE sources SET source_rank=9 WHERE id='src-a'").run()
    const t4 = '2026-12-16T02:00:00.000Z'
    recordAdapterBoardObservation(db, 'weibo', [
      { sourceId: 'src-a', rank: 9, engagementScore: 80 },
    ], 'b4', t4, new Map())
    const relistedA = db.prepare("SELECT * FROM sources WHERE id='src-a'").get() as Record<string, unknown>
    expect(Number(relistedA.consecutive_runs)).toBe(1)
    expect(relistedA.prev_rank).toBeNull()
    expect(relistedA.rank_delta).toBeNull()
    expect(relistedA.first_seen_at).toBe(t1)
    expect(relistedA.last_seen_at).toBe(t4)
    expect(Number(relistedA.best_rank)).toBe(2)

    // 排名历史：A 共 3 次观测（b1 #8 → b2 #2 → b4 #9）
    const history = getSourceRankHistory('src-a', 96, db)
    expect(history.map((point) => point.rank)).toEqual([8, 2, 9])
    // 历史裁剪：超过 96 条仅保留最近 96 条
    for (let index = 0; index < 120; index += 1) {
      const iso = new Date(Date.parse('2026-12-15T00:00:00.000Z') + index * 60_000).toISOString()
      db.prepare(
        `INSERT INTO source_rank_history (id, source_id, platform, rank, heat_raw, engagement_score, observed_at, batch_id)
         VALUES (?, 'src-a', 'weibo', ?, NULL, 1, ?, 'bulk')`,
      ).run(`bulk-${index}`, 10 + (index % 5), iso)
    }
    // 触发一次观测写历史，验证每源最多 96 条
    db.prepare("UPDATE sources SET source_rank=1 WHERE id='src-a'").run()
    recordAdapterBoardObservation(db, 'weibo', [{ sourceId: 'src-a', rank: 1 }], 'b5', '2026-12-16T03:00:00.000Z', new Map())
    expect(Number((db.prepare("SELECT COUNT(*) AS n FROM source_rank_history WHERE source_id='src-a'").get() as Record<string, unknown>).n)).toBe(96)
  })

  it('throttles unchanged rank observations within 10 minutes', () => {
    insertTopic(db, 'topic-h')
    insertSource(db, { id: 'src-h', topicId: 'topic-h', rank: 3, firstSeenAt: null, lastSeenAt: null, consecutiveRuns: 1, bestRank: null })
    const base = '2026-12-16T04:00:00.000Z'
    db.prepare("INSERT INTO current_board VALUES ('weibo','src-h','x')").run()
    recordAdapterBoardObservation(db, 'weibo', [{ sourceId: 'src-h', rank: 3 }], 'h1', base, new Map())
    recordAdapterBoardObservation(db, 'weibo', [{ sourceId: 'src-h', rank: 3 }], 'h2', '2026-12-16T04:05:00.000Z', new Map())
    expect(getSourceRankHistory('src-h', 96, db)).toHaveLength(1)
    // 超过 10 分钟再次写入
    recordAdapterBoardObservation(db, 'weibo', [{ sourceId: 'src-h', rank: 3 }], 'h3', '2026-12-16T04:11:00.000Z', new Map())
    expect(getSourceRankHistory('src-h', 96, db)).toHaveLength(2)
    // 排名变化立即写入（不节流）
    recordAdapterBoardObservation(db, 'weibo', [{ sourceId: 'src-h', rank: 2 }], 'h4', '2026-12-16T04:12:00.000Z', new Map())
    expect(getSourceRankHistory('src-h', 96, db)).toHaveLength(3)
  })

  it('computes deterministic new / surging / evergreen badges', () => {
    const now = Date.parse('2026-12-16T12:00:00.000Z')
    expect(computeLifecycleBadges({ firstSeenAt: '2026-12-16T11:00:00.000Z', consecutiveRuns: 1 }, now)).toEqual(['new'])
    expect(computeLifecycleBadges({ firstSeenAt: '2026-12-16T08:00:00.000Z', consecutiveRuns: 3 }, now)).toEqual([])
    expect(computeLifecycleBadges({ firstSeenAt: '2026-12-14T12:00:00.000Z', consecutiveRuns: 7 }, now)).toEqual(['evergreen'])
    expect(computeLifecycleBadges({ firstSeenAt: '2026-12-14T12:00:00.000Z', consecutiveRuns: 3, rankDelta: 5 }, now)).toEqual(['surging'])
    const cluster = computeClusterLifecycleBadges({
      firstSeenAt: '2026-12-14T00:00:00.000Z',
      sources: [
        { platform: 'weibo', firstSeenAt: '2026-12-16T11:30:00.000Z', consecutiveRuns: 2 },
        { platform: 'zhihu', firstSeenAt: '2026-12-16T11:45:00.000Z', consecutiveRuns: 2 },
      ],
    }, now)
    expect(cluster).toContain('surging')
  })
})

describe('跨平台扩散路径时间线', () => {
  it('orders hops by first appearance with relay offsets and cross-region lag', () => {
    const t0 = '2026-12-16T00:00:00.000Z'
    const t1 = '2026-12-16T00:35:00.000Z'
    const t2 = '2026-12-16T01:35:00.000Z'
    insertTopic(db, 'topic-s', { headline: '跨平台扩散测试' })
    insertSource(db, {
      id: 's-weibo', topicId: 'topic-s', platform: 'weibo', region: 'cn', detectedLang: 'zh',
      rank: 6, firstSeenAt: t0, consecutiveRuns: 4, bestRank: 2,
    })
    insertSource(db, {
      id: 's-zhihu', topicId: 'topic-s', platform: 'zhihu', region: 'cn', detectedLang: 'zh',
      rank: 9, firstSeenAt: t1, consecutiveRuns: 2,
    })
    insertSource(db, {
      id: 's-hn', topicId: 'topic-s', platform: 'hn', region: 'en', detectedLang: 'en',
      rank: 4, firstSeenAt: t2, consecutiveRuns: 1,
    })
    db.prepare(
      "INSERT INTO source_rank_history VALUES ('r1','s-weibo','weibo',8,NULL,40,'2026-12-16T00:00:00.000Z','b1')",
    ).run()
    db.prepare(
      "INSERT INTO source_rank_history VALUES ('r2','s-weibo','weibo',2,NULL,95,'2026-12-16T00:30:00.000Z','b2')",
    ).run()

    const timeline = getTopicSpreadTimeline('topic-s', db)
    expect(timeline).not.toBeNull()
    expect(timeline!.originPlatform).toBe('weibo')
    expect(timeline!.firstSeenAt).toBe(t0)
    expect(timeline!.hops.map((hop) => hop.platformKey)).toEqual(['weibo', 'zhihu', 'hn'])
    expect(timeline!.hops.map((hop) => hop.offsetMinutes)).toEqual([0, 35, 95])
    expect(timeline!.hops[0]!.bestRank).toBe(2)
    expect(timeline!.crossRegionLag).toMatchObject({
      fromRegion: 'cn',
      toRegion: 'en',
      lagMinutes: 95,
      firstOriginAt: t0,
      firstEchoAt: t2,
    })
    expect(timeline!.rankSeriesBySourceId['s-weibo']).toHaveLength(2)
    expect(getTopicSpreadTimeline('missing-topic', db)).toBeNull()
  })

  it('detects overseas-first echo into domestic platforms', () => {
    const t0 = '2026-12-16T05:00:00.000Z'
    const t1 = '2026-12-16T06:10:00.000Z'
    insertTopic(db, 'topic-en', { headline: '海外首发' })
    insertSource(db, {
      id: 'en-1', topicId: 'topic-en', platform: 'hn', region: 'en', detectedLang: 'en', firstSeenAt: t0,
    })
    insertSource(db, {
      id: 'cn-1', topicId: 'topic-en', platform: 'weibo', region: 'cn', detectedLang: 'zh', firstSeenAt: t1,
    })
    const timeline = getTopicSpreadTimeline('topic-en', db)
    expect(timeline!.crossRegionLag).toMatchObject({
      fromRegion: 'en', toRegion: 'cn', lagMinutes: 70,
    })
  })
})

describe('24h 爆发热力榜', () => {
  it('builds hourly matrix and four deterministic rankings', () => {
    const now = Date.parse('2026-12-16T12:00:00.000Z')
    const recent = '2026-12-16T11:20:00.000Z'
    // 飙升议题：2 平台，国内 rank_delta +9，1h 内新增两平台
    insertTopic(db, 'topic-burst', { headline: '爆发议题', heat: 92, updatedAt: '2026-12-16T11:40:00.000Z' })
    insertSource(db, {
      id: 'b-weibo', topicId: 'topic-burst', platform: 'weibo', region: 'cn', detectedLang: 'zh',
      rank: 1, firstSeenAt: '2026-12-16T10:00:00.000Z', consecutiveRuns: 2, rankDelta: 9,
    })
    insertSource(db, {
      id: 'b-hn', topicId: 'topic-burst', platform: 'hn', region: 'en', detectedLang: 'en',
      rank: 3, firstSeenAt: recent, consecutiveRuns: 1, rankDelta: 2,
    })
    // 新上榜单平台
    insertTopic(db, 'topic-new', { headline: '新上榜议题', heat: 60, category: 'finance', updatedAt: '2026-12-16T11:55:00.000Z' })
    insertSource(db, {
      id: 'n-zhihu', topicId: 'topic-new', platform: 'zhihu', region: 'cn', detectedLang: 'zh',
      rank: 5, firstSeenAt: '2026-12-16T11:50:00.000Z',
    })
    // 常青老议题
    insertTopic(db, 'topic-old', { headline: '常青议题', heat: 70, updatedAt: '2026-12-16T11:10:00.000Z' })
    insertSource(db, {
      id: 'o-weibo', topicId: 'topic-old', platform: 'weibo', region: 'cn', detectedLang: 'zh',
      rank: 4, firstSeenAt: '2026-12-15T20:00:00.000Z', consecutiveRuns: 8,
    })

    const snapshot = getBurstRadarSnapshot({ windowHours: 24 }, db, now)
    expect(snapshot.windowHours).toBe(24)
    expect(snapshot.hourlyMatrix).toHaveLength(24)
    expect(snapshot.generatedAt).toBe('2026-12-16T12:00:00.000Z')
    const totalNew = snapshot.hourlyMatrix.reduce((sum, bucket) => sum + bucket.newCount, 0)
    expect(totalNew).toBe(3)
    const totalCross = snapshot.hourlyMatrix.reduce((sum, bucket) => sum + bucket.crossPlatformCount, 0)
    expect(totalCross).toBe(1)
    expect(snapshot.hourlyMatrix.some((bucket) => bucket.intensity > 0)).toBe(true)

    expect(snapshot.surgingTopics[0]?.topicId).toBe('topic-burst')
    expect(snapshot.surgingTopics[0]?.maxRankDelta).toBe(9)
    expect(snapshot.newlyAppearedTopics.map((item) => item.topicId)).toContain('topic-new')
    expect(snapshot.newlyAppearedTopics.map((item) => item.topicId)).toContain('topic-burst')
    const cross = snapshot.crossPlatformTopics.find((item) => item.topicId === 'topic-burst')
    expect(cross).toBeDefined()
    expect(cross!.platformCount).toBe(2)
    expect(cross!.spreadMinutes).toBe(80)
    expect(cross!.crossRegionLagMinutes).toBe(80)
    expect(snapshot.crossRegionLagTopics[0]?.topicId).toBe('topic-burst')
    // 分类过滤
    const finance = getBurstRadarSnapshot({ windowHours: 24, category: 'finance' }, db, now)
    expect(finance.newlyAppearedTopics.map((item) => item.topicId)).toEqual(['topic-new'])
  })
})

describe('保留期清理联动', () => {
  it('prunes expired lifecycle/automation rows, trims history to 96 and keeps protected topic matches', () => {
    const nowMs = Date.parse('2026-12-16T12:00:00.000Z')
    const oldIso = '2026-10-01T00:00:00.000Z'
    insertTopic(db, 'topic-protected')
    insertTopic(db, 'topic-expired')
    const dir = mkdtempSync(join(tmpdir(), 'gn-r15-prune-'))
    try {
      db.prepare('INSERT INTO workspace_state(id, payload, updated_at) VALUES (1, ?, ?)')
        .run(JSON.stringify({ trackings: { 'topic-protected': { status: 'watching' } } }), oldIso)
      insertSource(db, { id: 'src-old', topicId: 'topic-expired', firstSeenAt: oldIso })
      insertSource(db, { id: 'src-fresh', topicId: 'topic-protected', firstSeenAt: '2026-12-16T11:00:00.000Z' })
      db.prepare(
        "INSERT INTO source_rank_history VALUES ('old-h','src-fresh','weibo',1,NULL,1,?,'old')",
      ).run(oldIso)
      for (let index = 0; index < 110; index += 1) {
        const iso = new Date(nowMs - index * 60_000).toISOString()
        db.prepare(
          "INSERT INTO source_rank_history VALUES (?, 'src-fresh', 'weibo', 2, NULL, 1, ?, 'recent')",
        ).run(`recent-${index}`, iso)
      }
      db.prepare(
        "INSERT INTO rule_matches VALUES ('rule-old','topic','topic-expired',?,'[]')",
      ).run(oldIso)
      db.prepare(
        "INSERT INTO rule_matches VALUES ('rule-old','topic','topic-protected',?,'[]')",
      ).run(oldIso)
      db.prepare(
        "INSERT INTO webhook_deliveries VALUES ('del-old','k','c','generic','rule','t','sent',200,NULL,?)",
      ).run(oldIso)
      const insertDelivery = db.prepare(
        "INSERT INTO webhook_deliveries VALUES (?,'k','c','generic','rule','t','sent',200,NULL,?)",
      )
      for (let index = 0; index < 505; index += 1) {
        insertDelivery.run(`del-recent-${index}`, new Date(nowMs - index * 1000).toISOString())
      }
      const result = pruneExpiredData(14, { db, nowMs, userDataDir: dir, dbPath: join(dir, 'glassnews.db'), compact: false })
      expect(result.deletedRankHistory).toBeGreaterThanOrEqual(15)
      expect(result.deletedRuleMatches).toBeGreaterThanOrEqual(1)
      expect(Number((db.prepare("SELECT COUNT(*) AS n FROM source_rank_history WHERE source_id='src-fresh'").get() as Record<string, unknown>).n)).toBe(96)
      expect(db.prepare("SELECT 1 FROM rule_matches WHERE rule_id='rule-old' AND entity_id='topic-expired'").get()).toBeUndefined()
      expect(db.prepare("SELECT 1 FROM rule_matches WHERE rule_id='rule-old' AND entity_id='topic-protected'").get()).toBeDefined()
      expect(db.prepare("SELECT 1 FROM webhook_deliveries WHERE id='del-old'").get()).toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
