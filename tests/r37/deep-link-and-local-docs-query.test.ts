import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => join(tmpdir(), 'glassnews-r37-local'),
    isPackaged: false,
    setAsDefaultProtocolClient: () => true,
    removeAsDefaultProtocolClient: () => true,
  },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import {
  CLIP_MAX_URL_LENGTH,
  CLIP_QUOTE_MAX_LENGTH,
} from '../../src/contracts/r37'
import { migrateDatabase } from '../../electron/backend/database'
import {
  DeepLinkRuntime,
  parseGlassNewsDeepLink,
} from '../../electron/deep-link-service'
import {
  getLocalDoc,
  importLocalDoc,
  listLocalDocs,
  queryLocalDocsPage,
} from '../../electron/backend/local-doc-importer'

const NOW = new Date('2026-12-18T12:00:00.000Z')
const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r37-query-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    try {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    } catch {
      // ignore cleanup race
    }
  }
})

afterAll(() => {
  vi.resetAllMocks()
})

function createDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  return db
}

describe('R37 W1 · glassnews://clip deep link upgrades', () => {
  it('parses bounded quote, whitelisted intent and public feed metadata', () => {
    const link = `glassnews://clip?url=${encodeURIComponent('https://example.com/a')}&title=${encodeURIComponent('标题')}&quote=${encodeURIComponent('被选中的句子')}&intent=later&feed=${encodeURIComponent('https://example.com/feed.xml')}`
    expect(parseGlassNewsDeepLink(link)).toEqual({
      ok: true,
      route: {
        kind: 'clip',
        url: 'https://example.com/a',
        title: '标题',
        quote: '被选中的句子',
        intent: 'later',
        feed: 'https://example.com/feed.xml',
      },
    })
    for (const intent of ['read', 'later', 'dossier', 'feed']) {
      const res = parseGlassNewsDeepLink(
        `glassnews://clip?url=${encodeURIComponent('https://example.com/a')}&intent=${intent}`,
      )
      expect(res.ok, intent).toBe(true)
      if (res.ok && res.route.kind === 'clip') expect(res.route.intent).toBe(intent)
    }
    // 既有只读 article 与无附加字段的 clip 形状保持不变。
    expect(parseGlassNewsDeepLink('glassnews://article?url=https%3A%2F%2Fexample.com%2Fa&title=T')).toEqual({
      ok: true,
      route: { kind: 'article', url: 'https://example.com/a', title: 'T' },
    })
    expect(parseGlassNewsDeepLink('glassnews://clip?url=https%3A%2F%2Fexample.com%2Fa')).toEqual({
      ok: true,
      route: { kind: 'clip', url: 'https://example.com/a' },
    })
  })

  it('rejects overlong quotes, control characters, non-whitelisted intents and unsafe feeds', () => {
    const base = `glassnews://clip?url=${encodeURIComponent('https://example.com/a')}`
    const bad = [
      `${base}&quote=${encodeURIComponent('x'.repeat(CLIP_QUOTE_MAX_LENGTH + 1))}`,
      `${base}&quote=${encodeURIComponent('line1\nline2')}`,
      `${base}&quote=${encodeURIComponent('tab\there')}`,
      `${base}&intent=archive`,
      `${base}&intent=LATER`,
      `${base}&feed=${encodeURIComponent('http://127.0.0.1/rss')}`,
      `${base}&feed=${encodeURIComponent('http://169.254.169.254/latest')}`,
      `${base}&feed=${encodeURIComponent('file:///etc/passwd')}`,
      `glassnews://clip?url=${encodeURIComponent('http://192.168.1.10/post')}`,
    ]
    for (const link of bad) {
      expect(parseGlassNewsDeepLink(link).ok, link).toBe(false)
    }
    const exactQuote = parseGlassNewsDeepLink(`${base}&quote=${encodeURIComponent('q'.repeat(CLIP_QUOTE_MAX_LENGTH))}`)
    expect(exactQuote.ok).toBe(true)
    if (exactQuote.ok && exactQuote.route.kind === 'clip') {
      expect(exactQuote.route.quote).toHaveLength(CLIP_QUOTE_MAX_LENGTH)
    }
  })

  it('widens only the clip route to 4,096 characters while other routes stay at 2,048', () => {
    const longUrl = `https://example.com/${'a'.repeat(1400)}`
    const clipLink = `glassnews://clip?url=${encodeURIComponent(longUrl)}&quote=${encodeURIComponent('q'.repeat(1000))}`
    expect(clipLink.length).toBeGreaterThan(2048)
    expect(clipLink.length).toBeLessThan(CLIP_MAX_URL_LENGTH)
    const parsed = parseGlassNewsDeepLink(clipLink)
    expect(parsed.ok).toBe(true)
    if (parsed.ok && parsed.route.kind === 'clip') {
      expect(parsed.route.quote).toHaveLength(1000)
    }

    const paddedClip = `glassnews://clip?url=${encodeURIComponent('https://example.com/a')}&pad=${'p'.repeat(CLIP_MAX_URL_LENGTH)}`
    expect(paddedClip.length).toBeGreaterThan(CLIP_MAX_URL_LENGTH)
    expect(parseGlassNewsDeepLink(paddedClip)).toEqual({ ok: false, error: '深度链接过长' })

    const paddedArticle = `glassnews://article?url=${encodeURIComponent('https://example.com/a')}&pad=${'p'.repeat(2100)}`
    expect(parseGlassNewsDeepLink(paddedArticle)).toEqual({ ok: false, error: '深度链接过长' })
    const paddedTopic = `glassnews://topic/${'a'.repeat(2100)}`
    expect(parseGlassNewsDeepLink(paddedTopic)).toEqual({ ok: false, error: '深度链接过长' })
  })

  it('keeps the full clip raw URL in runtime payloads and never touches network or database', () => {
    const sent: Array<{ rawUrl: string; route: unknown }> = []
    let focused = 0
    const runtime = new DeepLinkRuntime({
      focusMainWindow: () => { focused += 1 },
      sendToRenderer: (payload) => sent.push(payload),
      env: {},
      now: () => new Date('2026-12-18T12:00:00.000Z'),
    })
    const longUrl = `https://example.com/${'b'.repeat(1400)}`
    const link = `glassnews://clip?url=${encodeURIComponent(longUrl)}&quote=${encodeURIComponent('q'.repeat(1000))}`
    expect(link.length).toBeGreaterThan(2048)
    const parsed = runtime.handleIncomingUrl(link)
    expect(parsed.ok).toBe(true)
    expect(focused).toBe(1)
    expect(sent).toHaveLength(0)
    const pending = runtime.consumePending()
    expect(pending).toHaveLength(1)
    expect(pending[0]!.rawUrl).toBe(link)
    expect((pending[0]!.route as { kind: string; quote?: string }).quote).toHaveLength(1000)
    // 非法路由不入队、不聚焦。
    expect(runtime.handleIncomingUrl('glassnews://clip?url=https%3A%2F%2Fexample.com%2Fa&intent=bad').ok).toBe(false)
    expect(focused).toBe(1)
    expect(sent).toHaveLength(0)
    // 渲染器就绪后 runtime 事件直接投递且不落库（此测试未创建数据库）。
    runtime.handleIncomingUrl('glassnews://clip?url=https%3A%2F%2Fexample.com%2Fa&intent=dossier')
    expect(sent).toHaveLength(1)
    expect((sent[0]!.route as { kind: string; intent?: string }).intent).toBe('dossier')
  })
})

describe('R37 W1 · local document snapshot metadata and paged query', () => {
  it('stores clip metadata honestly: explicit publication only, otherwise capturedAt + sourceUrl', () => {
    const db = createDb()
    try {
      const imported = importLocalDoc(
        {
          fileName: 'snapshot.html',
          content: '<html><head><title>Snapshot Title</title></head><body><article><h1>Snapshot Title</h1><p>hello snapshot body</p></article></body></html>',
          sourceUrl: 'https://example.com/post',
          author: '  Jane\nDoe  ',
          publishedAt: '2026-12-01T08:00:00Z',
          clipOrigin: 'clipper-bridge',
        },
        db,
        { now: NOW },
      )
      expect(imported.ok, imported.error).toBe(true)
      expect(imported.doc).toMatchObject({
        fileName: 'snapshot.html',
        format: 'html',
        author: 'Jane Doe',
        publishedAt: '2026-12-01T08:00:00.000Z',
        sourceMeta: {
          sourceUrl: 'https://example.com/post',
          clipOrigin: 'clipper-bridge',
          capturedAt: NOW.toISOString(),
        },
      })
      const full = getLocalDoc(imported.doc!.id, db)
      expect(full?.plainText).toContain('hello snapshot body')

      const noDate = importLocalDoc(
        {
          fileName: 'snapshot-two.html',
          content: '<html><body><p>Body without a publication date</p></body></html>',
          sourceUrl: 'https://example.com/two',
          clipOrigin: 'glassnews-clip',
        },
        db,
        { now: NOW },
      )
      expect(noDate.ok).toBe(true)
      expect(noDate.doc?.publishedAt).toBeUndefined()
      expect(noDate.doc?.sourceMeta).toEqual({
        sourceUrl: 'https://example.com/two',
        clipOrigin: 'glassnews-clip',
        capturedAt: NOW.toISOString(),
      })
      const row = db
        .prepare('SELECT published_at, created_at, source_meta_json FROM local_imported_docs WHERE id = ?')
        .get(noDate.doc!.id) as { published_at: string | null; created_at: string; source_meta_json: string }
      expect(row.published_at).toBeNull()
      expect(row.created_at).toBe(NOW.toISOString())
      expect(row.source_meta_json).not.toContain('publishedAt')

      const invalidDate = importLocalDoc(
        {
          fileName: 'invalid-date.md',
          content: '# Title\n\nBody',
          sourceUrl: 'https://example.com/three',
          publishedAt: '2026-02-31',
          clipOrigin: 'snapshot',
        },
        db,
        { now: NOW },
      )
      expect(invalidDate.ok).toBe(true)
      expect(invalidDate.doc?.publishedAt).toBeUndefined()

      const dateOnly = importLocalDoc(
        { fileName: 'date-only.md', content: '# T\n\nBody', publishedAt: '2026-12-01' },
        db,
        { now: NOW },
      )
      expect(dateOnly.ok).toBe(true)
      expect(dateOnly.doc?.publishedAt).toBe('2026-12-01')

      const plain = importLocalDoc(
        { fileName: 'plain.txt', content: 'ordinary local text' },
        db,
        { now: NOW },
      )
      expect(plain.ok).toBe(true)
      expect(plain.doc?.sourceMeta).toBeUndefined()
      expect(plain.doc?.publishedAt).toBeUndefined()
    } finally {
      db.close()
    }
  })

  it('rejects unsafe source URLs and malformed clip origins without inserting rows', () => {
    const db = createDb()
    try {
      const before = (db.prepare('SELECT COUNT(*) AS c FROM local_imported_docs').get() as { c: number }).c
      for (const input of [
        { fileName: 'bad-url.html', content: '<p>x</p>', sourceUrl: 'http://127.0.0.1/private' },
        { fileName: 'bad-url.html', content: '<p>x</p>', sourceUrl: 'javascript:alert(1)' },
        { fileName: 'bad-url.html', content: '<p>x</p>', sourceUrl: 'http://example.com:8080/post' },
        { fileName: 'bad-origin.html', content: '<p>x</p>', clipOrigin: 'Bad Origin' },
        { fileName: 'bad-origin.html', content: '<p>x</p>', clipOrigin: '../etc' },
      ]) {
        const res = importLocalDoc(input, db, { now: NOW })
        expect(res.ok, JSON.stringify(input)).toBe(false)
      }
      const after = (db.prepare('SELECT COUNT(*) AS c FROM local_imported_docs').get() as { c: number }).c
      expect(after).toBe(before)
    } finally {
      db.close()
    }
  })

  it('pages beyond the 200-document list limit with real format counts and title/file/author filters', () => {
    const db = createDb()
    try {
      const insert = db.prepare(
        `INSERT INTO local_imported_docs
          (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      const formatFor = (i: number) =>
        i <= 120 ? 'md' : i <= 180 ? 'html' : i <= 210 ? 'txt' : i <= 225 ? 'pdf' : 'eml'
      for (let i = 1; i <= 230; i += 1) {
        const format = formatFor(i)
        const stamp = new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString()
        insert.run(
          `doc-${String(i).padStart(3, '0')}`,
          `local-doc://doc-${String(i).padStart(3, '0')}`,
          `note-${String(i).padStart(3, '0')}.${format}`,
          format,
          `Research Note ${String(i).padStart(3, '0')} ${format}`,
          '[{"type":"paragraph","text":"Body"}]',
          'Body',
          4,
          i % 10 === 0 ? 'Alice Zhang' : 'Bob Li',
          null,
          null,
          '{}',
          stamp,
          stamp,
        )
      }

      // 既有 listLocalDocs 仍保持 200 条上限，不被新接口改变。
      expect(listLocalDocs(db)).toHaveLength(200)

      const first = queryLocalDocsPage(undefined, db)
      expect(first.items).toHaveLength(50)
      expect(first.total).toBe(230)
      expect(first.hasMore).toBe(true)
      expect(first.formatCounts).toEqual({ md: 120, html: 60, txt: 30, pdf: 15, eml: 5 })
      expect(first.items[0]!.id).toBe('doc-230')

      const seen = new Set<string>()
      for (const offset of [0, 50, 100, 150, 200]) {
        const page = queryLocalDocsPage({ limit: 50, offset }, db)
        expect(page.items.length, String(offset)).toBe(offset === 200 ? 30 : 50)
        expect(page.total).toBe(230)
        expect(page.hasMore).toBe(offset < 200)
        for (const item of page.items) seen.add(item.id)
      }
      expect(seen.size).toBe(230)
      expect(queryLocalDocsPage({ limit: 50, offset: 230 }, db)).toMatchObject({ items: [], total: 230, hasMore: false })

      const md = queryLocalDocsPage({ format: 'md' }, db)
      expect(md.total).toBe(120)
      expect(md.items.every((item) => item.format === 'md')).toBe(true)
      expect(md.formatCounts).toEqual({ md: 120, html: 60, txt: 30, pdf: 15, eml: 5 })

      const alice = queryLocalDocsPage({ query: 'alice' }, db)
      expect(alice.total).toBe(23)
      expect(alice.items.every((item) => item.author === 'Alice Zhang')).toBe(true)
      expect(queryLocalDocsPage({ query: 'alice zhang' }, db).total).toBe(23)
      expect(queryLocalDocsPage({ query: 'ALICE', format: 'html' }, db).total).toBe(6)
      expect(queryLocalDocsPage({ query: 'research note 001' }, db).total).toBe(1)
      expect(queryLocalDocsPage({ query: 'note-120' }, db).total).toBe(1)
      // 通配符按字面量处理，不允许 %/_ 扩大匹配。
      expect(queryLocalDocsPage({ query: '%' }, db).total).toBe(0)
      expect(queryLocalDocsPage({ query: '_' }, db).total).toBe(0)
      expect(queryLocalDocsPage({ query: 'no-such-term' }, db)).toMatchObject({ total: 0, items: [], hasMore: false })
      // 分页上限钳制与非法格式回落。
      expect(queryLocalDocsPage({ limit: 500 }, db).items).toHaveLength(100)
      expect(queryLocalDocsPage({ limit: 0 }, db).items).toHaveLength(50)
      expect(queryLocalDocsPage({ format: 'exe' as never }, db).total).toBe(230)
    } finally {
      db.close()
    }
  })
})
