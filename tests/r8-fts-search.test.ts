import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => join(tmpdir(), 'glassnews-r8-wave5-test'),
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import { SOURCE_DIRECTORY } from '../src/contracts/desktop-source-directory'
import {
  deleteSearchDoc,
  getSearchIndexStats,
  querySearchIndex,
  rebuildSearchIndex,
  syncSavedArticlesInSearchIndex,
  upsertSearchDoc,
} from '../electron/backend/search-index'
import { loadTranslationsByTextMap } from '../electron/translation-service'

function createSeededSearchDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (v) => String(v).toLowerCase())
  migrateDatabase(db)

  const recentIso = new Date(Date.now() - 2 * 3600_000).toISOString()
  const oldIso = new Date(Date.now() - 15 * 24 * 3600_000).toISOString()

  // 1. topics
  db.prepare(
    `INSERT INTO topics (id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
  ).run(
    't-1',
    '开源推理模型发布新架构',
    '多机构联合评测显示新一代开源推理模型在代码与数学任务上表现突出',
    'ai',
    '["AI","推理模型"]',
    96,
    18,
    '均衡',
    '[1,2,3]',
    recentIso,
    'ai',
  )

  // 2. sources
  db.prepare(
    `INSERT INTO sources (id, url, platform, region, detected_lang, title, excerpt, author_handle, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, source_label)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    's-1',
    'https://example.com/deepseek-bench',
    'hn',
    'global',
    'en',
    'DeepSeek Reasoning Benchmark Analysis',
    'Detailed benchmark comparison for open weights reasoning models and chip efficiency',
    null,
    recentIso,
    recentIso,
    88,
    'neutral',
    'hash-s-1',
    '{}',
    'Hacker News',
  )

  // 3. article_cache (older 15d item to test timeRange)
  db.prepare(
    `INSERT INTO article_cache (url_hash, url, status, title, site_name, plain_text, excerpt, blocks_json, published_at, fetched_at)
     VALUES (?, ?, 'ok', ?, ?, ?, ?, '[]', ?, ?)`,
  ).run(
    'art-hash-1',
    'https://example.com/chip-roadmap',
    '国产芯片工艺演进观察',
    '芯片观察',
    '本文系统梳理了近三年先进封装与国产芯片制程演进路线。',
    '先进封装与国产芯片路线',
    oldIso,
    oldIso,
  )

  // 4. workspace_state savedArticles
  db.prepare(
    `INSERT INTO workspace_state (id, payload, updated_at) VALUES (1, ?, ?)`,
  ).run(
    JSON.stringify({
      savedArticles: [
        {
          url: 'https://example.com/saved-note',
          title: '本地知识库与离线阅读实践',
          excerpt: '使用 Markdown 与 SQLite 构建长期个人知识库',
          tags: ['知识库', '离线'],
          note: '重点参考里面的增量索引设计',
          platform: 'rss',
          sourceLabel: '技术周刊',
          savedAt: recentIso,
        },
      ],
    }),
    recentIso,
  )

  // 5. article_highlights
  db.prepare(
    `INSERT INTO article_highlights (id, article_url, normalized_url, article_title, platform, source_label, block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text, color, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, 18, ?, '', '', 'amber', ?, ?, ?)`,
  ).run(
    'hl-1',
    'https://example.com/deepseek-bench',
    'https://example.com/deepseek-bench',
    'DeepSeek Reasoning Benchmark Analysis',
    'hn',
    'Hacker News',
    '长思维链蒸馏显著降低了端侧部署门槛',
    '端侧推理成本拐点',
    recentIso,
    recentIso,
  )

  // 6. github_tracked_repos
  db.prepare(
    `INSERT INTO github_tracked_repos (key, repo_json, tags_json, note, release_ids_json, unread_json)
     VALUES (?, ?, ?, ?, '[]', '[]')`,
  ).run(
    'org/fast-inference',
    JSON.stringify({
      name: 'org/fast-inference',
      description: 'Zero-dependency local inference runtime for quantized models',
      language: 'Rust',
      updatedAt: recentIso,
    }),
    '["inference","rust"]',
    '关注 v2 量化内核更新',
  )

  // 7. debate_runs
  db.prepare(
    `INSERT INTO debate_runs (id, topic_id, provider_id, provider_kind, model, status, started_at, completed_at, output_json)
     VALUES (?, ?, 'test-p', 'openai', 'test-m', 'completed', ?, ?, ?)`,
  ).run(
    'deb-1',
    't-1',
    recentIso,
    recentIso,
    JSON.stringify({
      summary: '正方认为开源推理模型将在半年内追平闭源旗舰',
      verdict: '短期取决于算力与高质量合成数据供给',
    }),
  )

  return db
}

describe('R8 Wave 5: SQLite FTS5 trigram hybrid search', () => {
  it('attaches the linked topic to an indexed source even when the reader has not loaded that topic', () => {
    const db = createSeededSearchDb()
    try {
      db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('t-1', 's-1')
      rebuildSearchIndex(db)
      const result = querySearchIndex({ query: 'DeepSeek', scope: 'sources' }, db)
      expect(result.hits).toContainEqual(expect.objectContaining({ docId: 'source:s-1', entityId: 's-1', topicId: 't-1' }))
    } finally { db.close() }
  })

  it('indexes all 7 entity kinds and reports accurate stats', () => {
    const db = createSeededSearchDb()
    const stats = rebuildSearchIndex(db)

    expect(stats.totalDocs).toBe(7 + SOURCE_DIRECTORY.length)
    expect(stats.byKind.topic).toBe(1)
    expect(stats.byKind.source).toBe(1)
    expect(stats.byKind.article).toBe(1)
    expect(stats.byKind.saved).toBe(1)
    expect(stats.byKind.highlight).toBe(1)
    expect(stats.byKind.github).toBe(1)
    expect(stats.byKind.debate).toBe(1)
    expect(stats.byKind.directory).toBe(SOURCE_DIRECTORY.length)
    expect(stats.lastRebuiltAt).toBeTruthy()

    const queriedStats = getSearchIndexStats(db)
    expect(queriedStats.totalDocs).toBe(7 + SOURCE_DIRECTORY.length)
  })

  it('uses FTS5 trigram mode for >=3 char Chinese and English queries', () => {
    const db = createSeededSearchDb()
    rebuildSearchIndex(db)

    const zhRes = querySearchIndex({ query: '推理模型' }, db)
    expect(zhRes.mode).toBe('fts5')
    expect(zhRes.hits.length).toBeGreaterThanOrEqual(2)
    expect(zhRes.hits.some((h) => h.kind === 'topic')).toBe(true)
    expect(zhRes.hits.some((h) => h.kind === 'debate')).toBe(true)

    const enRes = querySearchIndex({ query: 'DeepSeek' }, db)
    expect(enRes.mode).toBe('fts5')
    expect(enRes.hits.some((h) => h.kind === 'source' && h.entityId === 's-1')).toBe(true)
  })

  it('automatically falls back to case-insensitive LIKE mode for 1-2 char queries', () => {
    const db = createSeededSearchDb()
    rebuildSearchIndex(db)

    const enShort = querySearchIndex({ query: 'AI' }, db)
    expect(enShort.mode).toBe('like')
    expect(enShort.hits.some((h) => h.kind === 'topic')).toBe(true)

    const zhShort = querySearchIndex({ query: '芯片' }, db)
    expect(zhShort.mode).toBe('like')
    expect(zhShort.hits.some((h) => h.kind === 'article')).toBe(true)
  })

  it('filters by scope and timeRange accurately', () => {
    const db = createSeededSearchDb()
    rebuildSearchIndex(db)

    const hlOnly = querySearchIndex({ query: '端侧推理', scope: 'highlights' }, db)
    expect(hlOnly.hits.length).toBe(1)
    expect(hlOnly.hits[0]?.kind).toBe('highlight')

    const ghOnly = querySearchIndex({ query: 'quantized', scope: 'github' }, db)
    expect(ghOnly.hits.length).toBe(1)
    expect(ghOnly.hits[0]?.kind).toBe('github')

    const art24h = querySearchIndex({ query: '国产芯片', timeRange: '24h' }, db)
    expect(art24h.hits.length).toBe(0)

    const art30d = querySearchIndex({ query: '国产芯片', timeRange: '30d' }, db)
    expect(art30d.hits.length).toBe(1)
    expect(art30d.hits[0]?.kind).toBe('article')
  })

  it('supports incremental upsert/delete, translation matching, and FTS5 special characters', () => {
    const db = createSeededSearchDb()
    rebuildSearchIndex(db)

    upsertSearchDoc(
      {
        docId: 'highlight:hl-inc',
        kind: 'highlight',
        entityId: 'hl-inc',
        title: 'Quantum Error Correction Paper',
        body: 'Fault tolerant logical qubits milestone',
        translationText: '容错逻辑量子比特迎来工程化里程碑',
        tags: 'pine',
        publishedAt: new Date().toISOString(),
      },
      db,
    )

    const trHit = querySearchIndex({ query: '逻辑量子比特', scope: 'highlights' }, db)
    expect(trHit.mode).toBe('fts5')
    expect(trHit.hits.length).toBe(1)
    expect(trHit.hits[0]?.matchedTranslation).toBe(true)

    // Special FTS5 syntax characters must not throw
    const specialRes = querySearchIndex({ query: '"推理" OR (DeepSeek*:)' }, db)
    expect(specialRes.mode === 'fts5' || specialRes.mode === 'like').toBe(true)

    deleteSearchDoc('highlight:hl-inc', db)
    const afterDelete = querySearchIndex({ query: '逻辑量子比特', scope: 'highlights' }, db)
    expect(afterDelete.hits.length).toBe(0)
  })

  it('hydrates translations.json into FTS5 rebuild, indexes real debate-parser output, and syncs saved articles', () => {
    const db = createSeededSearchDb()
    const recentIso = new Date().toISOString()

    // Insert real debate-parser.ts structured output
    db.prepare(
      `INSERT INTO debate_runs (id, topic_id, provider_id, provider_kind, model, status, started_at, completed_at, output_json)
       VALUES (?, ?, 'test-p', 'openai', 'test-m', 'completed', ?, ?, ?)`,
    ).run(
      'deb-real',
      't-1',
      recentIso,
      recentIso,
      JSON.stringify({
        messages: [
          {
            observerRole: 'economist',
            observerName: '经济观察员',
            stanceTag: '谨慎乐观',
            content: '算力租赁市场出现结构性分化',
            citedSourceIds: ['s-1'],
            round: 1,
          },
        ],
        consensus: ['端云协同推理将成为下半年主线'],
        coreDivergences: ['企业级私有化部署付费周期存在分歧'],
        branches72h: [
          {
            title: '云厂商跟进降价',
            probabilityRange: '55%-65%',
            triggerSignal: '头部API公布新阶梯报价',
            outcomeSummary: '中游应用毛利率短期抬升',
          },
        ],
      }),
    )

    // Write a temporary translations.json with duplicate sourceText (newer lastAccessedAt wins)
    const dir = mkdtempSync(join(tmpdir(), 'glassnews-r8-tr-'))
    try {
      const trPath = join(dir, 'translations.json')
      writeFileSync(
        trPath,
        JSON.stringify({
          version: 1,
          updatedAt: Date.now(),
          entries: {
            oldKey: {
              sourceText: 'DeepSeek Reasoning Benchmark Analysis',
              translatedText: '旧版翻译文本',
              lastAccessedAt: 1000,
              createdAt: 1000,
            },
            newKey: {
              sourceText: 'DeepSeek Reasoning Benchmark Analysis',
              translatedText: '深度求索推理基准横向测评',
              lastAccessedAt: 5000,
              createdAt: 2000,
            },
          },
        }),
        'utf8',
      )

      const trMap = loadTranslationsByTextMap(trPath)
      expect(trMap.get('DeepSeek Reasoning Benchmark Analysis')).toBe('深度求索推理基准横向测评')

      rebuildSearchIndex(db, { translationsByText: trMap })

      const trRes = querySearchIndex({ query: '深度求索推理基准' }, db)
      expect(trRes.mode).toBe('fts5')
      expect(trRes.hits.some((h) => h.kind === 'source' && h.entityId === 's-1' && h.matchedTranslation)).toBe(true)

      const debateRes = querySearchIndex({ query: '端云协同推理' }, db)
      expect(debateRes.hits.some((h) => h.kind === 'debate' && h.docId === 'debate:deb-real')).toBe(true)

      const branchRes = querySearchIndex({ query: '头部API公布新阶梯报价' }, db)
      expect(branchRes.hits.some((h) => h.kind === 'debate' && h.docId === 'debate:deb-real')).toBe(true)

      // Incremental savedArticles sync: replace old saved article with a new one
      syncSavedArticlesInSearchIndex(
        [
          {
            url: 'https://example.com/new-saved-guide',
            title: '边缘端编译器优化实战',
            excerpt: '针对 ARM 端侧的量化算子融合指南',
            tags: ['编译器'],
            note: '下周复现测试',
            platform: 'rss',
            sourceLabel: '系统周刊',
            savedAt: recentIso,
          },
        ],
        db,
      )

      const newSavedRes = querySearchIndex({ query: '边缘端编译器优化', scope: 'saved' }, db)
      expect(newSavedRes.hits).toHaveLength(1)
      const oldSavedRes = querySearchIndex({ query: '本地知识库与离线阅读', scope: 'saved' }, db)
      expect(oldSavedRes.hits).toHaveLength(0)

      // LIKE wildcard characters (% and _) must be escaped literally
      const pctRes = querySearchIndex({ query: '%' }, db)
      expect(pctRes.mode).toBe('like')
      // R23 精选报刊目录含「99% Invisible」：只应命中含字面 % 的文档，而非全库通配
      expect(pctRes.hits).toHaveLength(1)
      expect(pctRes.hits[0]?.title).toContain('%')

      const underRes = querySearchIndex({ query: '_' }, db)
      expect(underRes.mode).toBe('like')
      expect(underRes.hits).toHaveLength(0)

      // SAVEPOINT-wrapped upsert/delete must work cleanly inside an outer transaction
      db.exec('BEGIN')
      upsertSearchDoc(
        {
          docId: 'highlight:hl-tx',
          kind: 'highlight',
          entityId: 'hl-tx',
          title: 'Nested Tx Test',
          body: 'Savepoint atomicity check',
          tags: '',
          publishedAt: recentIso,
        },
        db,
      )
      deleteSearchDoc('highlight:hl-tx', db)
      db.exec('COMMIT')
      expect(querySearchIndex({ query: 'Savepoint' }, db).hits).toHaveLength(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
