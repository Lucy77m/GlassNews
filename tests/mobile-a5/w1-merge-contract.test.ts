import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { migrateDatabase } from '../../electron/backend/database'
import { buildDebatePrompt, buildDebateProviderPayload } from '../../electron/backend/provider'
import { buildEvidenceGuardrails } from '../../electron/backend/prompt-guardrails'
import { readCommentCache, writeCommentCache } from '../../electron/backend/comments/cache-store'
import { buildLocalSyncEnvelope, applyLocalSyncEnvelope } from '../../electron/backend/local-sync-merge'
import { clearFault, storage } from '../../electron/stability/storage-fault'
import { buildCommentCacheKey } from '../../src/core/comments/cache-pure'
import { buildDebatePrompt as buildMobileDebatePrompt } from '../../src/core/byok-provider-pure'
import { CandidateIndex as MobileCandidateIndex } from '../../src/core/sources-bridge'
import { CandidateIndex as DesktopCandidateIndex } from '../../electron/backend/clustering'
import { clustering as desktopXlingual } from '../../electron/backend/clustering-xlingual'
import type { BackendDebateInput } from '../../src/contracts/backend'
import type { TopicCluster } from '../../src/contracts/glassnews'
import type { LocalSyncEnvelope } from '../../src/contracts/r21'
import type { SavedArticleItem } from '../../src/contracts/workspace'

const date = '2026-12-19T01:05:00.000Z'
const topic = {
  id: 'w1-topic',
  headline: 'Synthetic merge fixture',
  neutralSummary: 'Test only',
  sources: [{ id: 'fixture-source', title: 'Synthetic title', excerpt: 'Synthetic quote', url: 'https://example.test/w1' }],
} as TopicCluster

function memoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  try {
    migrateDatabase(db)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

describe('A5 W1 desktop/mobile merge contracts', () => {
  it('does not route mobile feed clustering through the desktop-only cross-language engine', async () => {
    // R26 D1: desktop and mobile share src/core/clustering. The desktop-only cross-language
    // lexicon is injected in electron/backend/clustering-xlingual.ts; a fresh core module graph
    // (what mobile bundles without desktop code) stays unconfigured and returns null.
    expect(desktopXlingual.xlingual).toBe(true)
    expect(MobileCandidateIndex).toBe(DesktopCandidateIndex)
    vi.resetModules()
    const unconfigured = await import('../../src/core/clustering/xlingual-engine')
    expect(unconfigured.isXlingualLexiconConfigured()).toBe(false)
    expect(unconfigured.clustering.xlingual).toBe(false)
    expect(unconfigured.compareLanguages(
      { title: 'OpenAI launches GPT-5 model' },
      { title: 'OpenAI 发布 GPT-5 模型' },
    )).toBeNull()
    expect(unconfigured.extractEntityKeys('英伟达CEO黄仁勋在国会作证').size).toBe(0)

    const item = { title: 'Fixture launch', excerpt: '', publishedAt: date, url: 'https://example.test/w1-reader' }
    const index = new MobileCandidateIndex([{
      id: 'w1-cluster',
      headline: item.title,
      neutralSummary: item.excerpt,
      updatedAt: item.publishedAt,
      sourceUrls: [item.url],
    }])
    expect(index.match(item)).toEqual({ id: 'w1-cluster', score: 0.95 })
    expect(index.match({ ...item, publishedAt: '2026-12-24T01:05:00.000Z' })).toBeNull()
  })

  it('inserts desktop evidence guardrails in the provider payload without changing the mobile prompt', () => {
    const mobile = buildMobileDebatePrompt(topic, 2)
    const guardrails = { unverifiedCount: 2, cachedComments: [{ body: 'Synthetic public comment fixture' }] }
    const expected = mobile.replace('## 议题', buildEvidenceGuardrails(guardrails) + '\n## 议题')
    const input: BackendDebateInput = {
      clusterId: topic.id,
      providerId: 'fixture',
      baseUrl: 'http://127.0.0.1:11434',
      model: 'test model, not executed',
      maxRounds: 2,
      kind: 'ollama',
    }
    expect(mobile).not.toContain('## 证据优先级与风险约束')
    expect(buildDebatePrompt(topic, 2)).toContain('## 证据优先级与风险约束')
    expect(buildDebatePrompt(topic, 2)).not.toContain('已缓存真实公开评论摘要')
    expect(buildDebatePrompt(topic, 2, guardrails)).toBe(expected)
    expect(expected).toContain('2 条待证传闻')
    expect(expected).toContain('Synthetic public comment fixture')
    expect(buildDebateProviderPayload(input, topic, undefined, guardrails).body.messages)
      .toEqual([{ role: 'user', content: expected }])
  })

  it('uses the shared comment key while desktop writes still report and honor R24 storage faults', () => {
    const db = memoryDb()
    const cacheKey = buildCommentCacheKey('article', 'w1-fixture-target')
    const input = { cacheKey, scopeKind: 'article' as const, targetId: 'w1-fixture-target', payload: ['first fixture'], commentCount: 1, nowMs: Date.parse(date) }
    try {
      clearFault()
      expect(writeCommentCache(db, input)).toBe(true)
      db.exec('PRAGMA query_only = ON')
      expect(writeCommentCache(db, { ...input, payload: ['denied'] })).toBe(false)
      expect(storage.fault).toBe('SQLITE_READONLY')
      db.exec('PRAGMA query_only = OFF')
      expect(writeCommentCache(db, { ...input, payload: ['still blocked'] })).toBe(false)
      expect(readCommentCache(db, cacheKey, input.nowMs)?.payload).toEqual(['first fixture'])
      clearFault()
      expect(writeCommentCache(db, { ...input, payload: ['writable again'] })).toBe(true)
      expect(readCommentCache(db, cacheKey, input.nowMs)?.payload).toEqual(['writable again'])
    } finally {
      clearFault()
      db.close()
    }
  })

  it('round-trips the desktop highlight category alongside mobile workspace bookmarks', () => {
    const db = memoryDb()
    const now = date
    const item: SavedArticleItem = {
      id: 'bookmark-fixture',
      url: 'https://example.test/bookmark',
      title: 'Bookmark fixture',
      excerpt: '',
      platform: 'rss',
      publishedAt: now,
      savedAt: now,
    }
    const incoming: LocalSyncEnvelope = {
      schema: 1,
      exportedAt: now,
      deviceId: 'fixture-peer',
      entities: [{
        id: 'category-fixture',
        kind: 'highlight',
        updatedAt: now,
        deviceId: 'fixture-peer',
        payload: {
          articleUrl: 'https://example.test/highlight',
          normalizedUrl: 'https://example.test/highlight',
          articleTitle: 'Highlight fixture',
          platform: 'rss',
          quoteText: 'fixture',
          category: 'insight',
          createdAt: now,
        },
      }],
      tombstones: [],
    }
    try {
      applyLocalSyncEnvelope(db, incoming, { now })
      let output = buildLocalSyncEnvelope(db, { now, deviceId: 'fixture-desktop', workspace: { savedArticles: [item] } })
      expect(output.entities).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'category-fixture', kind: 'highlight', payload: expect.objectContaining({ category: 'insight' }) }),
        expect.objectContaining({ id: item.id, kind: 'bookmark', payload: expect.objectContaining({ url: item.url }) }),
      ]))
      const updatedAt = '2026-12-19T01:06:00.000Z'
      applyLocalSyncEnvelope(db, {
        ...incoming,
        exportedAt: updatedAt,
        entities: incoming.entities.map((entry) => ({ ...entry, updatedAt, payload: { ...entry.payload, category: 'verify' } })),
      }, { now: updatedAt })
      output = buildLocalSyncEnvelope(db, { now: updatedAt, deviceId: 'fixture-desktop' })
      expect(output.entities.find((entry) => entry.id === 'category-fixture')?.payload.category).toBe('verify')
    } finally {
      db.close()
    }
  })
})
