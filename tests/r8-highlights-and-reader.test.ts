import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => 'C:\\temp\\glassnews-test',
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import {
  createHighlight,
  deleteHighlight,
  listHighlights,
  updateHighlight,
} from '../electron/backend/highlights'
import {
  deleteReadingProgress,
  getReadingProgress,
  listReadingProgress,
  saveReadingProgress,
} from '../electron/backend/reading-progress'
import { pruneExpiredData } from '../electron/backend/storage-maintenance'
import type { ArticleBlock } from '../src/contracts/backend'
import { estimateReadingMinutes, extractArticleToc } from '../src/lib/article-toc'
import {
  buildAnnotatedSegments,
  findMatchesInBlocks,
  formatCitationQuote,
  resolveHighlightRangeInText,
} from '../src/lib/highlight-anchor'

function createMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON;')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) =>
    String(value).toLowerCase(),
  )
  migrateDatabase(db)
  return db
}

describe('Stage R8 Wave 1 · Highlights & Reading Progress SQLite CRUD', () => {
  it('supports create, normalized URL list, search/color filter, update, and delete', () => {
    const db = createMemoryDb()

    const created = createHighlight(
      {
        articleUrl: 'https://example.com/posts/llm-cache?utm_source=rss&spm=123',
        articleTitle: 'KV Cache 压缩实践',
        platform: 'hn',
        sourceLabel: 'Hacker News',
        blockIndex: 2,
        startOffset: 6,
        endOffset: 18,
        quoteText: '量化压缩可显著降低显存占用',
        prefixText: '在长上下文场景下，',
        suffixText: '，同时保持精度稳定。',
        color: 'amber',
        note: '适合整理进推理笔记',
      },
      db,
    )

    expect(created.id).toMatch(/^hl_/)
    expect(created.normalizedUrl).toBe('https://example.com/posts/llm-cache')
    expect(created.color).toBe('amber')

    // List by URL with different tracking params should still match via normalized_url
    const byUrl = listHighlights(
      { articleUrl: 'https://example.com/posts/llm-cache?fbclid=xyz' },
      db,
    )
    expect(byUrl).toHaveLength(1)
    expect(byUrl[0].id).toBe(created.id)

    // Filter by query and color (also verify LIKE wildcards % and _ are escaped literally)
    expect(listHighlights({ query: '显存占用' }, db)).toHaveLength(1)
    expect(listHighlights({ query: '%' }, db)).toHaveLength(0)
    expect(listHighlights({ query: '_' }, db)).toHaveLength(0)
    expect(listHighlights({ color: 'pine' }, db)).toHaveLength(0)

    // Update color & note
    const updated = updateHighlight({ id: created.id, color: 'pine', note: '已验证有效' }, db)
    expect(updated?.color).toBe('pine')
    expect(updated?.note).toBe('已验证有效')
    expect(listHighlights({ color: 'pine' }, db)).toHaveLength(1)

    // Delete
    expect(deleteHighlight(created.id, db)).toBe(true)
    expect(deleteHighlight(created.id, db)).toBe(false)
    expect(listHighlights({ articleUrl: 'https://example.com/posts/llm-cache' }, db)).toHaveLength(0)

    db.close()
  })

  it('persists and normalizes reading progress across tracking parameter variants', () => {
    const db = createMemoryDb()

    const saved = saveReadingProgress(
      {
        articleUrl: 'https://example.com/deep-dive?utm_medium=social',
        scrollRatio: 0.64,
        blockIndex: 11,
        scrollTop: 1420,
      },
      db,
    )
    expect(saved?.normalizedUrl).toBe('https://example.com/deep-dive')
    expect(saved?.scrollRatio).toBe(0.64)
    expect(saved?.blockIndex).toBe(11)

    const fetched = getReadingProgress('https://example.com/deep-dive?ref=home', db)
    expect(fetched?.scrollRatio).toBe(0.64)
    expect(fetched?.scrollTop).toBe(1420)

    const all = listReadingProgress(10, db)
    expect(all).toHaveLength(1)

    expect(deleteReadingProgress('https://example.com/deep-dive', db)).toBe(true)
    expect(getReadingProgress('https://example.com/deep-dive', db)).toBeNull()

    db.close()
  })

  it('protects highlighted articles and offline_pinned article_cache rows during retention pruning', () => {
    const db = createMemoryDb()
    const oldIso = '2025-01-01T00:00:00.000Z'
    const nowMs = Date.parse('2026-06-01T00:00:00.000Z')

    // Insert three expired article_cache rows:
    // 1. highlighted (unpinned) -> MUST be kept
    // 2. offline_pinned = 1 -> MUST be kept
    // 3. normal expired -> MUST be pruned
    const insertCache = db.prepare(`
      INSERT INTO article_cache (
        url_hash, url, status, content_source, title, blocks_json, plain_text,
        fetched_at, offline_pinned
      ) VALUES (?, ?, 'ok', 'readability', ?, '[]', 'body', ?, ?)
    `)
    insertCache.run('h1', 'https://example.com/highlighted', 'Highlighted', oldIso, 0)
    insertCache.run('h2', 'https://example.com/pinned', 'Pinned', oldIso, 1)
    insertCache.run('h3', 'https://example.com/expired', 'Expired', oldIso, 0)

    createHighlight(
      {
        articleUrl: 'https://example.com/highlighted?utm_source=test',
        articleTitle: 'Highlighted',
        platform: 'hn',
        sourceLabel: 'HN',
        blockIndex: 0,
        startOffset: 0,
        endOffset: 4,
        quoteText: 'body',
      },
      db,
    )

    const res = pruneExpiredData(30, { db, nowMs, compact: false })
    expect(res.deletedArticleCache).toBe(1)

    const remaining = (
      db.prepare('SELECT url_hash FROM article_cache ORDER BY url_hash ASC').all() as Array<{
        url_hash: string
      }>
    ).map((r) => r.url_hash)
    expect(remaining).toEqual(['h1', 'h2'])

    db.close()
  })

  it('prunes expired daily_briefings and unprotected reading_progress while keeping highlighted progress', () => {
    const db = createMemoryDb()
    const oldIso = '2025-01-01T00:00:00.000Z'
    const recentIso = '2026-05-20T00:00:00.000Z'
    const nowMs = Date.parse('2026-06-01T00:00:00.000Z')

    db.prepare(
      `INSERT INTO daily_briefings (id, date_key, generated_at, since_at, payload_json, ai_lead)
       VALUES (?, ?, ?, NULL, '{}', NULL)`,
    ).run('br-old', '2025-01-01', oldIso)
    db.prepare(
      `INSERT INTO daily_briefings (id, date_key, generated_at, since_at, payload_json, ai_lead)
       VALUES (?, ?, ?, NULL, '{}', NULL)`,
    ).run('br-new', '2026-05-20', recentIso)

    saveReadingProgress(
      { articleUrl: 'https://example.com/old-unprotected', scrollRatio: 0.4, blockIndex: 2, scrollTop: 300 },
      db,
      oldIso,
    )
    saveReadingProgress(
      { articleUrl: 'https://example.com/old-highlighted', scrollRatio: 0.7, blockIndex: 5, scrollTop: 700 },
      db,
      oldIso,
    )
    createHighlight(
      {
        articleUrl: 'https://example.com/old-highlighted',
        articleTitle: 'Protected',
        platform: 'hn',
        blockIndex: 0,
        startOffset: 0,
        endOffset: 5,
        quoteText: 'hello',
      },
      db,
      oldIso,
    )

    const res = pruneExpiredData(30, { db, nowMs, compact: false })
    expect(res.deletedDailyBriefings).toBe(1)
    expect(res.deletedReadingProgress).toBe(1)

    expect(db.prepare('SELECT id FROM daily_briefings').all()).toEqual([{ id: 'br-new' }])
    expect(db.prepare('SELECT normalized_url FROM reading_progress').all()).toEqual([
      { normalized_url: 'https://example.com/old-highlighted' },
    ])
    expect(listHighlights({}, db)).toHaveLength(1)

    db.close()
  })
})

describe('Stage R8 Wave 1 · Highlight anchoring, pure React segmentation, Ctrl+F & TOC', () => {
  it('resolves highlight range by exact offset, prefix/suffix fallback, and case-insensitive fallback', () => {
    const text = 'Alpha beta gamma delta epsilon zeta.'
    expect(
      resolveHighlightRangeInText(text, {
        startOffset: 11,
        endOffset: 16,
        quoteText: 'gamma',
        prefixText: 'beta ',
        suffixText: ' delta',
      }),
    ).toEqual({ start: 11, end: 16 })

    // Shifted paragraph: offset is stale, prefix/suffix disambiguates second occurrence
    const shifted = 'Intro: gamma first, then beta gamma delta end.'
    expect(
      resolveHighlightRangeInText(shifted, {
        startOffset: 0,
        endOffset: 5,
        quoteText: 'gamma',
        prefixText: 'beta ',
        suffixText: ' delta',
      }),
    ).toEqual({ start: 30, end: 35 })

    // Case-insensitive fallback
    expect(
      resolveHighlightRangeInText('Local-First Architecture', {
        startOffset: 99,
        endOffset: 105,
        quoteText: 'local-first',
        prefixText: '',
        suffixText: '',
      }),
    ).toEqual({ start: 0, end: 11 })
  })

  it('builds non-overlapping segments merging highlights and find matches safely without HTML injection', () => {
    const text = 'Hello <script>alert(1)</script> world!'
    const segments = buildAnnotatedSegments(
      text,
      [
        {
          id: 'hl_1',
          articleUrl: 'https://example.com/a',
          normalizedUrl: 'https://example.com/a',
          articleTitle: 'Test',
          platform: 'hn',
          sourceLabel: 'HN',
          blockIndex: 0,
          startOffset: 6,
          endOffset: 31,
          quoteText: '<script>alert(1)</script>',
          prefixText: 'Hello ',
          suffixText: ' world!',
          color: 'amber',
          note: '',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      [{ start: 14, end: 22, matchIndex: 0, active: true }],
    )

    expect(segments.map((s) => s.text).join('')).toBe(text)
    const activeFindSeg = segments.find((s) => s.findActive)
    expect(activeFindSeg?.text).toBe('alert(1)')
    expect(activeFindSeg?.highlight?.id).toBe('hl_1')
  })

  it('finds in-article matches across headings, paragraphs, and list items', () => {
    const blocks: ArticleBlock[] = [
      { type: 'heading', level: 2, text: 'Rust 推理引擎' },
      { type: 'paragraph', text: 'Rust 生态下的推理性能提升明显。' },
      { type: 'list', ordered: false, items: ['支持 rust 编译', '零外部依赖'] },
    ]
    const matches = findMatchesInBlocks(blocks, 'rust')
    expect(matches).toHaveLength(3)
    expect(matches[0]).toMatchObject({ blockIndex: 0, start: 0, end: 4 })
    expect(matches[1]).toMatchObject({ blockIndex: 1, start: 0, end: 4 })
    expect(matches[2]).toMatchObject({ blockIndex: 2, listItemIndex: 0, start: 3, end: 7 })
  })

  it('extracts TOC headings, estimates reading time, and formats citations', () => {
    const blocks: ArticleBlock[] = [
      { type: 'heading', level: 2, text: '背景与动机' },
      { type: 'paragraph', text: '这是一段中文测试内容。'.repeat(40) },
      { type: 'heading', level: 3, text: '架构细节' },
      { type: 'paragraph', text: 'word '.repeat(200) },
    ]

    const toc = extractArticleToc(blocks)
    expect(toc).toEqual([
      { id: 'gn-heading-0', blockIndex: 0, level: 2, text: '背景与动机' },
      { id: 'gn-heading-2', blockIndex: 2, level: 3, text: '架构细节' },
    ])

    const { minutes: mins } = estimateReadingMinutes(blocks)
    expect(mins).toBeGreaterThanOrEqual(2)

    const citation = formatCitationQuote(
      '本地优先架构',
      '架构白皮书',
      '技术博客',
      'https://example.com/paper',
    )
    expect(citation).toContain('> 本地优先架构')
    expect(citation).toContain('《架构白皮书》')
    expect(citation).toContain('https://example.com/paper')
  })
})
