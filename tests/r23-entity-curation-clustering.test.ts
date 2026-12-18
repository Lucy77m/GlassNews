import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({ root: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => stub.root, getVersion: () => '0.1.1' },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (value: string) => Buffer.from(value, 'utf8'),
    decryptString: (data: Buffer) => data.toString('utf8'),
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import { buildEntityProfile } from '../electron/backend/entity-profile'
import {
  applyActiveCurationOverrides,
  listTopicCurationOverrides,
  mergeTopics,
  resolveCurationTopicId,
  revertTopicCuration,
  splitTopicSource,
} from '../electron/backend/topic-curation'
import {
  generalizationPenaltyFactor,
  timeSpanDecayFactor,
} from '../electron/backend/clustering-features'
import { ENTITY_MATCHERS } from '../electron/backend/clustering-ontology'
import {
  compareExternalComments,
  filterExternalComments,
  EXTERNAL_COMMENT_HIGH_LIKE_THRESHOLD,
} from '../src/lib/comment-sort'
import type { ExternalComment } from '../src/contracts/r22'

const nowIso = '2026-12-18T12:00:00.000Z'

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r23-entity-'))
})

afterEach(() => {
  rmSync(stub.root, { recursive: true, force: true })
})

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  return db
}

function insertTopic(db: DatabaseSync, id: string, headline: string, heat: number, extra: { category?: string; updatedAt?: string } = {}): void {
  db.prepare(
    `INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
     VALUES (?, ?, '', '[]', ?, 0, '', '[]', 0, 0, ?, ?)`,
  ).run(id, headline, heat, extra.updatedAt ?? nowIso, extra.category ?? 'ai')
}

function insertSource(db: DatabaseSync, id: string, title: string): void {
  db.prepare(
    `INSERT INTO sources (id, url, platform, region, title, excerpt, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, time_basis)
     VALUES (?, ?, 'rss', 'cn', ?, '', ?, ?, 0, 'neutral', ?, '{}', 'unknown')`,
  ).run(id, `https://example.com/${id}`, title, nowIso, nowIso, id)
}

function link(db: DatabaseSync, topicId: string, sourceId: string): void {
  db.prepare('INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run(topicId, sourceId)
}

describe('R23 Wave W5 · entity 30-day profile, topic curation and zero-AI clustering hardening', () => {
  it('aggregates an entity 30-day profile from topics, rumors, differences, repos and dossiers', () => {
    const db = freshDb()
    try {
      insertTopic(db, 't-openai-1', 'OpenAI 发布新一代模型', 82)
      insertTopic(db, 't-openai-2', 'OpenAI 完成新一轮融资', 60)
      insertTopic(db, 't-other', '足球联赛战报', 40, { category: 'sports' })
      insertSource(db, 's1', 'OpenAI 报道一')
      insertSource(db, 's2', 'OpenAI 报道二')
      insertSource(db, 's3', 'OpenAI 融资报道')
      link(db, 't-openai-1', 's1')
      link(db, 't-openai-1', 's2')
      link(db, 't-openai-2', 's3')

      db.prepare(
        `INSERT INTO topic_snapshots (id, topic_id, trigger, created_at, heat_index, temperature_gap_score, cn_sentiment_avg, en_sentiment_avg, source_ids_json, dominant_narrative)
         VALUES ('snap-1', ?, 'manual', ?, 82, 12, 0.4, -0.2, '["s1"]', '')`,
      ).run('t-openai-1', nowIso)

      db.prepare(
        `INSERT INTO topic_rumor_state (topic_id, rumor_domain, auto_state, updated_at) VALUES (?, 'general', 'unverified', ?)`,
      ).run('t-openai-1', nowIso)

      const insertRevision = db.prepare(
        `INSERT INTO report_revisions (topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, time_basis, content_key, recorded_at)
         VALUES ('t-openai-1', 's1', 'cn', ?, ?, 'OpenAI 季度营收', ?, 'https://example.com/r', 'unknown', ?, ?)`,
      )
      insertRevision.run(1, nowIso, 'OpenAI 季度营收达到 $10 billion 规模。', 'k1', nowIso)
      insertRevision.run(2, nowIso, 'OpenAI 季度营收达到 $20 billion 规模。', 'k2', nowIso)

      db.prepare(
        `INSERT INTO github_tracked_repos (key, repo_json, tags_json, note, release_ids_json, unread_json)
         VALUES ('openai/whisper', ?, '[]', '', '[]', '[]')`,
      ).run(JSON.stringify({ name: 'openai/whisper', url: 'https://github.com/openai/whisper' }))

      db.prepare(
        `INSERT INTO topic_dossiers (id, title, created_at, updated_at) VALUES ('dossier-1', 'OpenAI 选题单', ?, ?)`,
      ).run(nowIso, nowIso)
      db.prepare(
        `INSERT INTO dossier_items (id, dossier_id, item_kind, entity_id, title, user_note, sort_order, added_at)
         VALUES ('di1', 'dossier-1', 'topic', 't-openai-1', 'OpenAI 选题', '', 0, ?)`,
      ).run(nowIso)

      const profile = buildEntityProfile({ entity: 'OpenAI', days: 30 }, db, nowIso)
      expect(profile.entity).toBe('OpenAI')
      expect(profile.days).toBe(30)
      expect(profile.topicCount).toBe(2)
      expect(profile.sourceCount).toBe(3)
      expect(profile.daily).toHaveLength(30)
      expect(profile.aliases.map((alias) => alias.toLowerCase())).toContain('openai')
      expect(profile.rumors.unverified).toBe(1)
      expect(profile.differences.total).toBeGreaterThanOrEqual(1)
      expect(profile.differences.numeric).toBeGreaterThanOrEqual(1)
      expect(profile.githubRepos.map((repo) => repo.key)).toContain('openai/whisper')
      expect(profile.dossierIds).toContain('dossier-1')
      expect(profile.topics.every((topic) => topic.headline.includes('OpenAI'))).toBe(true)

      const empty = buildEntityProfile({ entity: '', days: 7 }, db, nowIso)
      expect(empty.topicCount).toBe(0)
      expect(empty.daily).toHaveLength(7)
    } finally {
      db.close()
    }
  })

  it('merges, splits and reverts topic curation with reversibility and recluster fidelity', () => {
    const db = freshDb()
    try {
      insertTopic(db, 'tA', '议题 A', 30)
      insertTopic(db, 'tB', '议题 B', 20)
      insertSource(db, 'sa', 'A 来源')
      insertSource(db, 'sb', 'B 来源')
      link(db, 'tA', 'sa')
      link(db, 'tB', 'sb')

      const merged = mergeTopics(db, { sourceTopicId: 'tA', targetTopicId: 'tB', reason: 'same event' }, nowIso)
      expect(merged.ok).toBe(true)
      expect(merged.override?.kind).toBe('merge')
      expect(merged.override?.active).toBe(true)
      expect((db.prepare('SELECT COUNT(*) AS n FROM topic_sources WHERE topic_id = ?').get('tB') as { n: number }).n).toBe(2)
      expect(db.prepare('SELECT id FROM topics WHERE id = ?').get('tA')).toBeUndefined()
      expect(resolveCurationTopicId(db, 'tA', 'sa')).toBe('tB')

      // Simulate recluster moving a source back; applyActiveCurationOverrides must restore merge.
      db.prepare('INSERT OR IGNORE INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at) VALUES (?, ?, \'\', \'[]\', 0, 0, \'\', \'[]\', ?)').run('tA', '议题 A 恢复', nowIso)
      link(db, 'tA', 'sa')
      link(db, 'tB', 'sa')
      const applied = applyActiveCurationOverrides(db)
      expect(applied).toBeGreaterThanOrEqual(1)
      expect(db.prepare('SELECT 1 FROM topic_sources WHERE topic_id = ? AND source_id = ?').get('tA', 'sa')).toBeUndefined()

      const reverted = revertTopicCuration(db, merged.override!.id, nowIso)
      expect(reverted.ok).toBe(true)
      expect(reverted.override?.active).toBe(false)
      expect(listTopicCurationOverrides(db)[0]?.active).toBe(false)

      // Split
      insertTopic(db, 'tC', '议题 C', 15)
      insertSource(db, 'sc1', 'C 来源一')
      insertSource(db, 'sc2', 'C 来源二')
      link(db, 'tC', 'sc1')
      link(db, 'tC', 'sc2')
      const split = splitTopicSource(db, { topicId: 'tC', sourceId: 'sc1', newHeadline: 'C 拆分议题' }, nowIso)
      expect(split.ok).toBe(true)
      expect(split.createdTopicId).toBeTruthy()
      expect(resolveCurationTopicId(db, 'tC', 'sc1')).toBe(split.createdTopicId)
      const revertSplit = revertTopicCuration(db, split.override!.id, nowIso)
      expect(revertSplit.ok).toBe(true)
      expect(db.prepare('SELECT 1 FROM topic_sources WHERE topic_id = ? AND source_id = ?').get('tC', 'sc1')).toBeTruthy()
      expect(db.prepare('SELECT id FROM topics WHERE id = ?').get(split.createdTopicId!)).toBeUndefined()
    } finally {
      db.close()
    }
  })

  it('exposes deterministic time-decay and Stratum-2 generalization helpers', () => {
    expect(timeSpanDecayFactor(0, 48 * 3600_000)).toBe(1)
    expect(timeSpanDecayFactor(48 * 3600_000, 48 * 3600_000)).toBeCloseTo(0.85, 5)
    expect(timeSpanDecayFactor(24 * 3600_000, 48 * 3600_000)).toBeCloseTo(0.925, 5)
    expect(timeSpanDecayFactor(10, 0)).toBe(1)

    expect(generalizationPenaltyFactor({
      entities: 1, notable: 0, strongFacets: 0, models: 0, dates: 0, actions: 0, salientShared: 0, lexical: 0.2,
    })).toBe(0.6)
    expect(generalizationPenaltyFactor({
      entities: 1, notable: 1, strongFacets: 0, models: 0, dates: 0, actions: 0, salientShared: 0, lexical: 0.2,
    })).toBe(1)
    expect(generalizationPenaltyFactor({
      entities: 0, notable: 0, strongFacets: 0, models: 0, dates: 0, actions: 0, salientShared: 0, lexical: 0.2,
    })).toBe(1)
  })

  it('expands the clustering ontology to CN/EN/JA/KO alias alignment', () => {
    const matcher = (id: string) => ENTITY_MATCHERS.find((entry) => entry.id === id)
    const deepseek = matcher('deepseek')
    expect(deepseek).toBeTruthy()
    expect(deepseek!.pattern.test('ディープシーク')).toBe(true)
    expect(deepseek!.pattern.test('딥시크')).toBe(true)
    expect(deepseek!.pattern.test('深度求索')).toBe(true)
    const openai = matcher('openai')
    expect(openai!.pattern.test('オープンAI')).toBe(true)
    expect(openai!.pattern.test('오픈AI')).toBe(true)
  })

  it('sorts and filters external comments client-side without network', () => {
    const base = { platformLabel: 'X', externalId: 'e', author: 'a', depth: 0 } as const
    const comments: ExternalComment[] = [
      { ...base, id: 'c1', platform: 'v2ex', body: 'hello world', likeCount: 2, replyCount: 10, publishedAt: '2026-12-18T10:00:00.000Z' },
      { ...base, id: 'c2', platform: 'hackernews', body: 'big news', likeCount: 9, replyCount: 1, publishedAt: '2026-12-18T09:00:00.000Z' },
      { ...base, id: 'c3', platform: 'v2ex', body: 'plain', likeCount: 1, replyCount: 4, publishedAt: '2026-12-18T11:00:00.000Z' },
    ]
    const mostLiked = [...comments].sort((a, b) => compareExternalComments(a, b, 'most-liked'))
    expect(mostLiked.map((c) => c.id)).toEqual(['c2', 'c1', 'c3'])
    const mostReplies = [...comments].sort((a, b) => compareExternalComments(a, b, 'most-replies'))
    expect(mostReplies.map((c) => c.id)).toEqual(['c1', 'c3', 'c2'])
    const latest = [...comments].sort((a, b) => compareExternalComments(a, b, 'latest'))
    expect(latest.map((c) => c.id)).toEqual(['c3', 'c1', 'c2'])
    expect([...comments].sort((a, b) => compareExternalComments(a, b, 'default')).map((c) => c.id)).toEqual(['c1', 'c2', 'c3'])

    expect(filterExternalComments(comments, { platform: 'v2ex' }).map((c) => c.id)).toEqual(['c1', 'c3'])
    expect(filterExternalComments(comments, { keyword: 'BIG' }).map((c) => c.id)).toEqual(['c2'])
    expect(filterExternalComments(comments, { onlyHighLikes: true, highLikeThreshold: EXTERNAL_COMMENT_HIGH_LIKE_THRESHOLD }).map((c) => c.id)).toEqual(['c2'])
  })
})
