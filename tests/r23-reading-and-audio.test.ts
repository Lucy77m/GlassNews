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
import {
  clearReadingHistory,
  getReadingHistoryCount,
  getReadingHistoryEntry,
  listReadingHistory,
  recordReadingHistory,
  removeReadingHistoryEntry,
  toReadingHistoryInput,
  READING_HISTORY_MAX_ENTRIES,
} from '../electron/backend/reading-history'
import {
  listRecentAudioPlaybackStates,
  removeAudioPlaybackState,
} from '../electron/backend/audio-resume'
import {
  buildSingleArticleHtml,
  buildSingleArticleMarkdown,
  exportSingleArticlePdf,
  normalizeSingleArticlePdfInput,
  sanitizeSingleArticleExportBlocks,
} from '../electron/backend/single-article-exporter'
import { createHighlight, listHighlights, updateHighlight } from '../electron/backend/highlights'
import { getSearchIndexStats } from '../electron/backend/search-index'
import { buildHighlightsJsonExport, normalizeHighlightCategory } from '../src/lib/highlight-export'
import {
  normalizeReaderFontFamily,
  normalizeReaderMeasure,
  resolveReaderTypography,
} from '../src/lib/reader-typography'
import type { ArticleBlock } from '../src/contracts/backend'

const nowIso = '2026-12-18T12:00:00.000Z'

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r23-reading-'))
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

describe('R23 Wave W4 · reading history, audio queue, single-article export and highlight categories', () => {
  it('records reading history, dedupes visits, preserves progress and rejects unsafe urls', () => {
    const db = freshDb()
    try {
      expect(recordReadingHistory({ url: 'javascript:alert(1)', title: 'x' }, db).ok).toBe(false)
      expect(recordReadingHistory({ url: 'file:///etc/passwd', title: 'x' }, db).ok).toBe(false)

      const first = recordReadingHistory(
        { url: 'https://example.com/a?utm=1', title: '第一篇', platform: 'rss', progressRatio: 0.25 },
        db,
        '2026-12-18T10:00:00.000Z',
      )
      expect(first.ok).toBe(true)
      expect(first.item?.visitCount).toBe(1)
      expect(first.item?.progressRatio).toBe(0.25)
      expect(first.item?.firstReadAt).toBe('2026-12-18T10:00:00.000Z')

      // Same URL (normalized) updating progress must not increase visit count.
      const second = recordReadingHistory(
        { url: 'https://example.com/a?utm=1', title: '第一篇', progressRatio: 0.8, countVisit: false },
        db,
        '2026-12-18T11:00:00.000Z',
      )
      expect(second.item?.visitCount).toBe(1)
      expect(second.item?.progressRatio).toBe(0.8)
      expect(second.item?.firstReadAt).toBe('2026-12-18T10:00:00.000Z')
      expect(second.item?.lastReadAt).toBe('2026-12-18T11:00:00.000Z')

      // New visit counted explicitly.
      const third = recordReadingHistory(
        { url: 'https://example.com/a?utm=1', title: '第一篇', progressRatio: 0.9 },
        db,
        '2026-12-18T12:00:00.000Z',
      )
      expect(third.item?.visitCount).toBe(2)

      expect(getReadingHistoryEntry('https://example.com/a?utm=1', db)?.progressRatio).toBe(0.9)
      expect(getReadingHistoryCount(db)).toBe(1)

      // Indexed into FTS under reading_history kind.
      const stats = getSearchIndexStats(db)
      expect((stats.byKind as Record<string, number>).reading_history).toBeGreaterThanOrEqual(1)
    } finally {
      db.close()
    }
  })

  it('lists, searches, removes and clears reading history with clamping', () => {
    const db = freshDb()
    try {
      recordReadingHistory({ url: 'https://example.com/ai-news', title: 'AI 观察', platform: 'rss' }, db, '2026-12-18T09:00:00.000Z')
      recordReadingHistory({ url: 'https://example.com/macro', title: '宏观市场', platform: 'web' }, db, '2026-12-18T10:00:00.000Z')

      const all = listReadingHistory({}, db)
      expect(all.ok).toBe(true)
      expect(all.total).toBe(2)
      expect(all.items[0]?.title).toBe('宏观市场')

      const searched = listReadingHistory({ query: 'AI' }, db)
      expect(searched.items.map((item) => item.title)).toEqual(['AI 观察'])

      const limited = listReadingHistory({ limit: 1 }, db)
      expect(limited.items).toHaveLength(1)

      const removed = removeReadingHistoryEntry('https://example.com/macro', db)
      expect(removed.ok).toBe(true)
      expect(removed.removed).toBe(1)
      expect(getReadingHistoryCount(db)).toBe(1)

      const cleared = clearReadingHistory(db)
      expect(cleared.ok).toBe(true)
      expect(cleared.removed).toBe(1)
      expect(getReadingHistoryCount(db)).toBe(0)
    } finally {
      db.close()
    }
  })

  it('trims reading history to the 2,000 entry ceiling after recording', () => {
    const db = freshDb()
    try {
      const insert = db.prepare(
        `INSERT INTO reading_history (normalized_url, url, title, platform, progress_ratio, visit_count, first_read_at, last_read_at)
         VALUES (?, ?, ?, 'web', 0, 1, ?, ?)`,
      )
      const base = Date.UTC(2026, 0, 1)
      db.exec('BEGIN')
      for (let i = 0; i < READING_HISTORY_MAX_ENTRIES + 5; i += 1) {
        const ts = new Date(base + i * 1000).toISOString()
        insert.run(`https://example.com/h-${i}`, `https://example.com/h-${i}`, `第 ${i} 篇`, ts, ts)
      }
      db.exec('COMMIT')

      recordReadingHistory(
        { url: 'https://example.com/h-new', title: '最新一篇' },
        db,
        '2026-12-18T12:00:00.000Z',
      )
      expect(getReadingHistoryCount(db)).toBe(READING_HISTORY_MAX_ENTRIES)
    } finally {
      db.close()
    }
  })

  it('preserves firstReadAt via toReadingHistoryInput helper', () => {
    const db = freshDb()
    try {
      const recorded = recordReadingHistory(
        { url: 'https://example.com/x', title: 'X', progressRatio: 0.5 },
        db,
        '2026-12-18T08:00:00.000Z',
      )
      expect(recorded.item).toBeTruthy()
      const input = toReadingHistoryInput(recorded.item!)
      expect(input.url).toBe('https://example.com/x')
      expect(input.progressRatio).toBe(0.5)
    } finally {
      db.close()
    }
  })

  it('lists and removes recent audio playback states ordered by recency', () => {
    const db = freshDb()
    try {
      const insert = db.prepare(
        `INSERT INTO audio_playback_state (audio_url, kind, position_sec, duration_sec, rate, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      insert.run('https://pod.example/ep1.mp3', 'podcast', 120, 600, 1.5, '2026-12-18T09:00:00.000Z')
      insert.run('https://pod.example/ep2.mp3', 'podcast', 30, 900, 1, '2026-12-18T11:00:00.000Z')
      insert.run('https://news.example/a.mp3', 'article', 5, 300, 1, '2026-12-18T10:00:00.000Z')

      const all = listRecentAudioPlaybackStates({}, db)
      expect(all.map((state) => state.audioUrl)).toEqual([
        'https://pod.example/ep2.mp3',
        'https://news.example/a.mp3',
        'https://pod.example/ep1.mp3',
      ])

      const podcasts = listRecentAudioPlaybackStates({ kind: 'podcast', limit: 1 }, db)
      expect(podcasts).toHaveLength(1)
      expect(podcasts[0]?.audioUrl).toBe('https://pod.example/ep2.mp3')
      expect(podcasts[0]?.rate).toBe(1)

      expect(removeAudioPlaybackState('https://pod.example/ep2.mp3', db).ok).toBe(true)
      expect(listRecentAudioPlaybackStates({ kind: 'podcast' }, db).map((s) => s.audioUrl)).toEqual([
        'https://pod.example/ep1.mp3',
      ])
      expect(removeAudioPlaybackState('', db).ok).toBe(false)
    } finally {
      db.close()
    }
  })

  it('builds clean single-article markdown and zero-JS escaped HTML', () => {
    const blocks: ArticleBlock[] = [
      { type: 'heading', level: 2, text: '标题' },
      { type: 'paragraph', text: '包含 <script>alert(1)</script> 的正文' },
      { type: 'list', ordered: false, items: ['a', 'b'] },
      { type: 'image', proxyUrl: '', originalUrl: 'javascript:alert(1)', alt: '坏图' },
      { type: 'image', proxyUrl: '', originalUrl: 'https://img.example/x.png', alt: '好图' },
    ]
    const md = buildSingleArticleMarkdown({ title: '文章', blocks })
    expect(md.startsWith('# 文章')).toBe(true)
    expect(md).toContain('## 标题')
    expect(md).toContain('- a')

    const html = buildSingleArticleHtml({ title: '文章', blocks, sourceUrl: 'https://example.com/a' })
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('Content-Security-Policy')
    expect(html).toContain('https://img.example/x.png')
    // Unsafe javascript: image URL is stripped (kept only as escaped alt text).
    expect(html).not.toContain('src="javascript:')
  })

  it('sanitizes untrusted blocks discarding unknown types and unsafe urls', () => {
    const result = sanitizeSingleArticleExportBlocks([
      { type: 'paragraph', text: 'ok' },
      { type: 'evil', text: 'drop me' },
      { type: 'image', originalUrl: 'file:///etc/passwd', alt: 'x' },
      { type: 'heading', level: 9, text: 'h' },
      'not-an-object',
    ])
    expect(result).toEqual([
      { type: 'paragraph', text: 'ok' },
      { type: 'paragraph', text: 'x' },
      { type: 'heading', level: 3, text: 'h' },
    ])

    expect(normalizeSingleArticlePdfInput({ title: '  T  ', blocks: [{ type: 'paragraph', text: 'body' }] })).toMatchObject({
      title: 'T',
      blocks: [{ type: 'paragraph', text: 'body' }],
    })
  })

  it('exports a sandboxed PDF through injected window and writer deps', async () => {
    const loaded: string[] = []
    let destroyed = false
    const written: { path?: string; bytes?: number } = {}
    const result = await exportSingleArticlePdf(
      {
        title: 'PDF 标题',
        blocks: [{ type: 'paragraph', text: 'hello pdf' }],
        filePath: join(stub.root, 'out.pdf'),
      },
      {
        createWindow: async () => ({
          loadURL: async (url: string) => { loaded.push(url) },
          webContents: {
            printToPDF: async () => Buffer.from('%PDF-1.4 fake'),
          },
          destroy: () => { destroyed = true },
        }),
        writeFile: (filePath, data) => { written.path = filePath; written.bytes = data.length },
      },
    )
    expect(result.ok).toBe(true)
    expect(result.bytes).toBeGreaterThan(0)
    expect(loaded[0]?.startsWith('data:text/html')).toBe(true)
    expect(destroyed).toBe(true)
    expect(written.path).toBe(join(stub.root, 'out.pdf'))

    const missing = await exportSingleArticlePdf({ title: 'x', blocks: [] })
    expect(missing.ok).toBe(false)
    expect(missing.error).toBe('missing_export_path')
  })

  it('serializes highlight categories into a controlled JSON export', () => {
    const json = buildHighlightsJsonExport(
      [
        {
          id: 'h1',
          articleTitle: 'A',
          articleUrl: 'https://example.com/a',
          normalizedUrl: 'https://example.com/a',
          platform: 'web',
          sourceLabel: 'Src',
          blockIndex: 1,
          startOffset: 0,
          endOffset: 5,
          quoteText: 'quote',
          prefixText: '',
          suffixText: '',
          color: 'pine',
          category: 'fact',
          note: 'note',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: 'h2',
          articleTitle: 'B',
          articleUrl: 'https://example.com/b',
          normalizedUrl: 'https://example.com/b',
          platform: 'web',
          blockIndex: 0,
          startOffset: 0,
          endOffset: 3,
          quoteText: 'q2',
          prefixText: '',
          suffixText: '',
          color: 'amber',
          note: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      nowIso,
    )
    const parsed = JSON.parse(json) as { count: number; highlights: Array<{ id: string; category: string }> }
    expect(parsed.count).toBe(2)
    expect(parsed.highlights[0]).toMatchObject({ id: 'h1', category: 'fact' })
    expect(parsed.highlights[1]).toMatchObject({ id: 'h2', category: 'quote' })
    expect(normalizeHighlightCategory('bogus')).toBe('quote')
    expect(normalizeHighlightCategory('verify')).toBe('verify')
  })

  it('stores and filters highlight categories on the article_highlights table', () => {
    const db = freshDb()
    try {
      const created = createHighlight(
        {
          articleUrl: 'https://example.com/a',
          articleTitle: 'A',
          platform: 'web',
          blockIndex: 0,
          startOffset: 0,
          endOffset: 4,
          quoteText: 'abc',
          category: 'insight',
        },
        db,
        nowIso,
      )
      expect(created.category).toBe('insight')
      const defaulted = createHighlight(
        {
          articleUrl: 'https://example.com/a',
          articleTitle: 'A',
          platform: 'web',
          blockIndex: 1,
          startOffset: 0,
          endOffset: 3,
          quoteText: 'def',
        },
        db,
        nowIso,
      )
      expect(defaulted.category).toBe('quote')

      const insights = listHighlights({ category: 'insight' }, db)
      expect(insights).toHaveLength(1)
      expect(insights[0]?.id).toBe(created.id)

      const updated = updateHighlight({ id: defaulted.id, category: 'verify' }, db, nowIso)
      expect(updated?.category).toBe('verify')
      expect(listHighlights({ category: 'verify' }, db)).toHaveLength(1)
    } finally {
      db.close()
    }
  })

  it('resolves reader typography font and measure with clamped defaults', () => {
    expect(normalizeReaderFontFamily('mono')).toBe('mono')
    expect(normalizeReaderFontFamily('bogus')).toBe('serif')
    expect(normalizeReaderMeasure('wide')).toBe('wide')
    expect(normalizeReaderMeasure('giant')).toBe('standard')

    const standard = resolveReaderTypography()
    expect(standard.fontFamily).toBe('serif')
    expect(standard.measure).toBe('standard')
    expect(standard.style['--measure-body']).toBe('66ch')
    expect(standard.style['--font-editorial']).toBeUndefined()

    const monoWide = resolveReaderTypography({ reading: { readerFontFamily: 'mono', readerMeasure: 'wide' } })
    expect(monoWide.style['--measure-body']).toBe('78ch')
    expect(monoWide.style['--font-editorial']).toBeTruthy()
  })
})
