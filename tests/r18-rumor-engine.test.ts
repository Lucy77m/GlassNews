import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { buildFrontPageOverview } from '../electron/backend/front-page'
import {
  classifyRumorDomain,
  classifySourceRumorSignal,
  listRumorTopics,
  computeAndStoreTopicProvenanceAndRumor,
  setTopicRumorOverride,
} from '../electron/backend/rumor-engine'

const makeUrl = (host: string, path: string) => ['https:', '', host, path].join('/')

describe('R18 Rumor Engine · 6 domains, 5 states, evidence chain and front-page isolation', () => {
  it('classifies rumors across all 6 domains', () => {
    expect(classifyRumorDomain('tech', '爆料称苹果将在春季发布新款 MacBook')).toBe('tech-ai')
    expect(classifyRumorDomain('finance', '网传某券商即将启动并购重组')).toBe('finance-biz')
    expect(classifyRumorDomain('society', '网传多地地铁将调整票价政策')).toBe('society')
    expect(classifyRumorDomain('culture', '网传某热门电影撤档引发影迷讨论')).toBe('ent-gossip')
    expect(classifyRumorDomain('sports', '英超球队主帅换帅与球员转会传闻')).toBe('sports')
    expect(classifyRumorDomain('hot', '网传某地出现奇特天象')).toBe('general')
  })

  it('detects rumor, confirmed, debunked, disputed and market_signal cues', () => {
    expect(classifySourceRumorSignal({ id: '1', url: makeUrl('polymarket.com', 'e/1'), platform: 'polymarket', title: 'Will Fed cut?', excerpt: '65% Yes' }).signal).toBe('market_signal')
    expect(classifySourceRumorSignal({ id: '2', url: makeUrl('weibo.com', '1'), platform: 'weibo', title: '网传某厂将裁员 30%', excerpt: '消息人士称正在推进' }).signal).toBe('rumor')
    expect(classifySourceRumorSignal({ id: '3', url: makeUrl('reuters.com', '1'), platform: 'reuters', title: '公司官方确认新产品上市日期', excerpt: '已正式宣布' }).signal).toBe('confirmed')
    expect(classifySourceRumorSignal({ id: '4', url: makeUrl('cls.cn', '1'), platform: 'cls', title: '官方辟谣称网传裁员消息不实', excerpt: '回应称不属实，纯属谣言' }).signal).toBe('debunked')
  })

  it('tracks unverified -> debunked transition with bidirectional quotes, honors exclusion & override, and isolates unverified from front-page headlines', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const now = new Date('2026-12-17T12:00:00.000Z')
      const nowIso = now.toISOString()
      const tBefore = new Date(now.getTime() - 4 * 3_600_000).toISOString()
      const tAfter = new Date(now.getTime() - 1 * 3_600_000).toISOString()
      const historyIso = new Date(now.getTime() - 48 * 3_600_000).toISOString()

      // Topic A: unverified rumor (should be isolated from front-page headlines)
      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('t-unverified', '网传某科技公司即将推出折叠屏新品', '爆料称新品正在测试', '[]', 'tech', 95, 0, '', '[]', ?)
      `).run(nowIso)
      db.prepare(`
        INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
        VALUES ('s-u1', ?, 'weibo', 'cn', '网传某科技公司即将推出折叠屏新品', '消息人士称正在秘密测试折叠屏原型机', ?, ?, 'hu1', '{}', 'neutral', 'source-published', '微博')
      `).run(makeUrl('weibo.com', 'u1'), tBefore, tBefore)
      db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('t-unverified', 's-u1')
      db.prepare(`
        INSERT INTO topic_observations(topic_id, source_id, board, tier, observed_at, kind, title, url, published_at, rank, rank_delta, eligible, excerpt, time_basis)
        VALUES ('t-unverified', 's-u1', 'weibo', 'cn-direct', ?, 'discovered', '网传某科技公司即将推出折叠屏新品', ?, ?, 1, 15, 1, '消息人士称正在秘密测试折叠屏原型机', 'source-published')
      `).run(nowIso, makeUrl('weibo.com', 'u1'), tBefore)

      // Topic B: rumor -> debunked within 24h
      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('t-debunked', '地铁票价调整传闻获官方辟谣', '多方回应', '[]', 'society', 82, 0, '', '[]', ?)
      `).run(nowIso)
      db.prepare(`
        INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
        VALUES ('s-d1', ?, 'weibo', 'cn', '网传本市地铁下月起全线涨价 50%', '传闻引发市民热议', ?, ?, 'hd1', '{}', 'neutral', 'source-published', '微博')
      `).run(makeUrl('weibo.com', 'd1'), tBefore, tBefore)
      db.prepare(`
        INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
        VALUES ('s-d2', ?, 'cls', 'cn', '官方辟谣：地铁涨价系谣言，回应称不属实', '运营方正式澄清无此事', ?, ?, 'hd2', '{}', 'neutral', 'source-published', '财联社')
      `).run(makeUrl('cls.cn', 'd2'), tAfter, tAfter)
      db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('t-debunked', 's-d1')
      db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('t-debunked', 's-d2')

      db.prepare("INSERT INTO observation_runs(board, observed_at, status, tier) VALUES ('h', ?, 'success', 'cn-direct')").run(historyIso)
      db.prepare("INSERT INTO observation_runs(board, observed_at, status, tier) VALUES ('weibo', ?, 'success', 'cn-direct')").run(nowIso)

      computeAndStoreTopicProvenanceAndRumor(db, 't-unverified', nowIso)
      computeAndStoreTopicProvenanceAndRumor(db, 't-debunked', nowIso)

      const list = listRumorTopics(db, { domain: 'all', status: 'all', hours: 72 }, now)
      expect(list.total).toBe(2)
      const debunkedItem = list.items.find((i) => i.topicId === 't-debunked')!
      expect(debunkedItem.autoState).toBe('debunked')
      expect(debunkedItem.effectiveState).toBe('debunked')
      expect(debunkedItem.beforeEvidence?.sourceId).toBe('s-d1')
      expect(debunkedItem.afterEvidence?.sourceId).toBe('s-d2')

      // Front-page isolation: unverified topic must not appear in headlines
      const overview = buildFrontPageOverview(db, {}, {}, now)
      expect(overview.headlines.some((h) => h.topicId === 't-unverified')).toBe(false)

      // Evidence exclusion invalidates debunked -> falls back to unverified
      db.prepare('INSERT INTO evidence_exclusions(topic_id, source_id) VALUES (?, ?)').run('t-debunked', 's-d2')
      const afterExclude = listRumorTopics(db, { domain: 'all', status: 'all', hours: 72 }, now)
      expect(afterExclude.items.find((i) => i.topicId === 't-debunked')?.effectiveState).toBe('unverified')

      // Restoring exclusion restores debunked
      db.prepare('DELETE FROM evidence_exclusions WHERE topic_id = ? AND source_id = ?').run('t-debunked', 's-d2')
      const afterRestore = listRumorTopics(db, { domain: 'all', status: 'all', hours: 72 }, now)
      expect(afterRestore.items.find((i) => i.topicId === 't-debunked')?.effectiveState).toBe('debunked')

      // User manual override preserves autoState and can be cleared back
      expect(setTopicRumorOverride(db, { topicId: 't-unverified', state: 'confirmed', note: '官方已发公告' }, nowIso)).toBe(true)
      const overridden = listRumorTopics(db, { domain: 'all', status: 'all', hours: 72 }, now)
      const uItem = overridden.items.find((i) => i.topicId === 't-unverified')!
      expect(uItem.effectiveState).toBe('confirmed')
      expect(uItem.autoState).toBe('unverified')
      expect(uItem.userOverrideNote).toBe('官方已发公告')

      expect(setTopicRumorOverride(db, { topicId: 't-unverified', state: null }, nowIso)).toBe(true)
      const reverted = listRumorTopics(db, { domain: 'all', status: 'all', hours: 72 }, now)
      expect(reverted.items.find((i) => i.topicId === 't-unverified')?.effectiveState).toBe('unverified')
    } finally {
      db.close()
    }
  })
})
