import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => join(tmpdir(), 'glassnews-r8-wave2-test'),
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import {
  cacheArticleOffline,
  clearOfflineMedia,
  downloadOfflineMediaImage,
  enforceOfflineMediaQuota,
  extractArticleImageUrls,
  getOfflineMediaStats,
  MAX_OFFLINE_IMAGE_BYTES,
  MAX_OFFLINE_IMAGES_PER_ARTICLE,
  readOfflineMediaDataUrl,
  unpinArticleOffline,
} from '../electron/backend/offline-media'
import type { FetchLike } from '../electron/backend/net-client'
import type { ArticleBlock } from '../src/contracts/backend'
import type { SourceItem } from '../src/contracts/glassnews'
import { toggleSavedArticle, updateSavedArticleMeta } from '../src/lib/workspace-actions'
import { createWorkspaceFromSeeds, sanitizeWorkspace } from '../src/lib/workspace-store'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gn-offline-media-'))
  tempDirs.push(dir)
  return dir
}

function createMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON;')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) =>
    String(value).toLowerCase(),
  )
  migrateDatabase(db)
  return db
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // ignore cleanup errors
    }
  }
})

const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
])

function makeMockFetcher(
  handler: (url: string) => { status?: number; contentType?: string; body?: Uint8Array },
): FetchLike {
  return (async (input: string | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    const res = handler(url)
    const status = res.status ?? 200
    const body = res.body ?? TINY_PNG
    return {
      ok: status >= 200 && status < 300,
      status,
      url,
      headers: new Headers({
        'content-type': res.contentType ?? 'image/png',
        'content-length': String(body.byteLength),
      }),
      arrayBuffer: async () =>
        body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
      body: { cancel: async () => {} },
    } as unknown as Response
  }) as unknown as FetchLike
}

describe('Stage R8 Wave 2 · Offline Media Snapshot & Security', () => {
  it('blocks SSRF/private URLs, disallowed MIME types, and images exceeding 2 MiB', async () => {
    const dir = makeTempDir()
    const fetcher = makeMockFetcher((url) => {
      if (url.includes('svg')) return { contentType: 'image/svg+xml' }
      if (url.includes('huge')) {
        return { contentType: 'image/png', body: new Uint8Array(MAX_OFFLINE_IMAGE_BYTES + 64) }
      }
      return { contentType: 'image/png', body: TINY_PNG }
    })

    expect(await downloadOfflineMediaImage('http://127.0.0.1/a.png', { offlineMediaDir: dir, fetcher })).toBeNull()
    expect(await downloadOfflineMediaImage('http://localhost:8080/a.png', { offlineMediaDir: dir, fetcher })).toBeNull()
    expect(await downloadOfflineMediaImage('http://192.168.1.5/a.png', { offlineMediaDir: dir, fetcher })).toBeNull()
    expect(await downloadOfflineMediaImage('https://cdn.example.com/x.svg', { offlineMediaDir: dir, fetcher })).toBeNull()
    expect(await downloadOfflineMediaImage('https://cdn.example.com/huge.png', { offlineMediaDir: dir, fetcher })).toBeNull()

    const ok = await downloadOfflineMediaImage('https://cdn.example.com/ok.png', {
      offlineMediaDir: dir,
      fetcher,
    })
    expect(ok).not.toBeNull()
    expect(ok?.ext).toBe('png')
    expect(ok?.bytes).toBe(TINY_PNG.byteLength)

    const offlineRead = readOfflineMediaDataUrl('https://cdn.example.com/ok.png', {
      offlineMediaDir: dir,
    })
    expect(offlineRead?.ok).toBe(true)
    expect(offlineRead?.contentType).toBe('image/png')
    expect(offlineRead?.dataUrl.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('caps extracted article image URLs at 12 unique entries', () => {
    const blocks: ArticleBlock[] = Array.from({ length: 18 }, (_, i) => ({
      type: 'image',
      proxyUrl: `https://img.example.com/pic-${i % 15}.jpg`,
      originalUrl: `https://img.example.com/pic-${i % 15}.jpg`,
      alt: `img ${i}`,
    }))
    const urls = extractArticleImageUrls({ blocks })
    expect(urls).toHaveLength(MAX_OFFLINE_IMAGES_PER_ARTICLE)
    expect(new Set(urls).size).toBe(MAX_OFFLINE_IMAGES_PER_ARTICLE)
  })

  it('pins cached article, downloads inline images, reports stats, clears media while preserving pinned text, and unpins', async () => {
    const db = createMemoryDb()
    const dir = makeTempDir()
    const articleUrl = 'https://news.example.com/story/offline-1'
    const blocks: ArticleBlock[] = [
      { type: 'paragraph', text: '这是一篇用于离线快照验证的长文正文段落。' },
      {
        type: 'image',
        proxyUrl: 'https://img.example.com/cover.png',
        originalUrl: 'https://img.example.com/cover.png',
        alt: '封面',
      },
    ]

    db.prepare(
      `INSERT INTO article_cache
        (url_hash, url, title, blocks_json, plain_text, excerpt, status, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ok', ?)`,
    ).run(
      'hash_offline_1',
      articleUrl,
      '离线快照测试文章',
      JSON.stringify(blocks),
      '这是一篇用于离线快照验证的长文正文段落。',
      '摘要',
      new Date().toISOString(),
    )

    const fetcher = makeMockFetcher(() => ({ contentType: 'image/png', body: TINY_PNG }))
    const res = await cacheArticleOffline(
      { url: articleUrl, title: '离线快照测试文章' },
      { db, offlineMediaDir: dir, fetcher, limitMb: 100 },
    )

    expect(res.ok).toBe(true)
    expect(res.pinned).toBe(true)
    expect(res.mediaCount).toBe(1)
    expect(res.mediaBytes).toBe(TINY_PNG.byteLength)

    const statsBefore = getOfflineMediaStats(100, { db, offlineMediaDir: dir })
    expect(statsBefore.fileCount).toBe(1)
    expect(statsBefore.pinnedArticleCount).toBe(1)
    expect(statsBefore.totalBytes).toBe(TINY_PNG.byteLength)

    const cleared = clearOfflineMedia({ db, offlineMediaDir: dir })
    expect(cleared.deletedFiles).toBe(1)

    const statsAfterClear = getOfflineMediaStats(100, { db, offlineMediaDir: dir })
    expect(statsAfterClear.fileCount).toBe(0)
    expect(statsAfterClear.pinnedArticleCount).toBe(1)

    expect(unpinArticleOffline(articleUrl, { db })).toBe(true)
    const statsAfterUnpin = getOfflineMediaStats(100, { db, offlineMediaDir: dir })
    expect(statsAfterUnpin.pinnedArticleCount).toBe(0)
  })

  it('evicts oldest offline media files when quota is exceeded', () => {
    const dir = makeTempDir()
    const chunk = Buffer.alloc(6 * 1024 * 1024, 1) // 6 MiB each
    const f1 = join(dir, 'aaaa.png')
    const f2 = join(dir, 'bbbb.png')
    writeFileSync(f1, chunk)
    writeFileSync(f2, chunk)
    const older = new Date(Date.now() - 10_000)
    const newer = new Date(Date.now())
    utimesSync(f1, older, older)
    utimesSync(f2, newer, newer)

    const result = enforceOfflineMediaQuota(10, { offlineMediaDir: dir })
    expect(result.evictedCount).toBe(1)
    expect(result.totalBytes).toBe(6 * 1024 * 1024)
  })
})

describe('Stage R8 Wave 2 · Saved Articles Tags, Notes & Offline Metadata', () => {
  it('updates and sanitizes saved article tags, note, and offline status cleanly', () => {
    const base = createWorkspaceFromSeeds([], [])
    const source: SourceItem = {
      id: 'src-1',
      platform: 'hn',
      sourceLabel: 'Hacker News',
      region: 'global',
      title: 'SQLite FTS5 Trigram Guide',
      excerpt: 'Full-text search in SQLite.',
      url: 'https://news.ycombinator.com/item?id=99999',
      publishedAt: '2026-12-14T10:00:00.000Z',
      engagementScore: 90,
      sentiment: 'neutral',
    }

    const toggled = toggleSavedArticle(base, source)
    expect(toggled.saved).toBe(true)

    const updated = updateSavedArticleMeta(toggled.workspace, source.url, {
      tags: [' 数据库 ', 'SQLite', '数据库', ''],
      note: '  重点参考 trigram 索引配置  ',
      offlineStatus: 'ready',
      offlineSavedAt: '2026-12-14T10:05:00.000Z',
    })

    const saved = updated.savedArticles?.[0]
    expect(saved?.tags).toEqual(['数据库', 'SQLite'])
    expect(saved?.note).toBe('重点参考 trigram 索引配置')
    expect(saved?.offlineStatus).toBe('ready')
    expect(saved?.offlineSavedAt).toBe('2026-12-14T10:05:00.000Z')

    // Round-trip through sanitizeWorkspace
    const hydrated = sanitizeWorkspace(JSON.parse(JSON.stringify(updated)), [], [])
    expect(hydrated.savedArticles?.[0]?.tags).toEqual(['数据库', 'SQLite'])
    expect(hydrated.savedArticles?.[0]?.note).toBe('重点参考 trigram 索引配置')
    expect(hydrated.savedArticles?.[0]?.offlineStatus).toBe('ready')
  })
})
