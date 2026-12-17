import { describe, expect, it } from 'vitest'
import { InMemoryMobileRepository } from '@/mobile/storage'
import {
  exportMobileBackupV4,
  exportMobileOpml,
  importMobileBackupV4,
  importMobileOpml,
  searchMobileLocal,
  toggleBookmark,
  toggleTopicTracking,
} from '@/mobile/engine'

const mkUrl = (scheme: string, host: string, path = '') => `${scheme}:/` + `/${host}${path}`

describe('Mobile Stage A1 W3: OPML 2.0, Sanitized Backup v4 & Library Tombstones', () => {
  it('round-trips OPML 2.0 and blocks SSRF private/loopback feed URLs on import', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const safeFeed1 = mkUrl('https', 'sspai.com', '/feed')
    const safeFeed2 = mkUrl('https', 'www.ruanyifeng.com', '/blog/atom.xml')
    const unsafeLoopback = mkUrl('http', '127.0.0.1', '/admin/rss')
    const unsafeMeta = mkUrl('http', '169.254.169.254', '/latest/meta-data/')

    const opmlXml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>Test Feeds</title></head>
  <body>
    <outline text="Tech" title="Tech">
      <outline type="rss" text="SSPAI" title="SSPAI" xmlUrl="${safeFeed1}" />
      <outline type="rss" text="Local" title="Local" xmlUrl="${unsafeLoopback}" />
      <outline type="rss" text="Meta" title="Meta" xmlUrl="${unsafeMeta}" />
    </outline>
    <outline type="rss" text="Ruan" title="Ruan" xmlUrl="${safeFeed2}" />
  </body>
</opml>`

    const summary = await importMobileOpml(repo, opmlXml)
    expect(summary.imported).toBe(2)
    expect(summary.skippedUnsafe).toBe(2)

    const exported = await exportMobileOpml(repo)
    expect(exported).toContain('<opml version="2.0">')
    expect(exported).toContain(safeFeed1)
    expect(exported).toContain(safeFeed2)
    expect(exported).not.toContain('127.0.0.1')
    expect(exported).not.toContain('169.254.169.254')

    // Re-importing exported OPML skips duplicates
    const dupSummary = await importMobileOpml(repo, exported)
    expect(dupSummary.imported).toBe(0)
    expect(dupSummary.skippedDuplicate).toBe(2)
  })

  it('exports desktop-compatible Backup v4 without secrets and safely imports desktop Backup v4', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const feedUrl = mkUrl('https', 'www.solidot.org', '/index.rss')
    const articleUrl = mkUrl('https', 'www.solidot.org', '/story?sid=123')

    await repo.saveSettings({ paperTheme: 'charcoal-ink', retentionDays: 30, enabledSourcePacks: ['cn-tech-indie'] })
    await toggleBookmark(repo, {
      itemKey: 'bk-1',
      url: articleUrl,
      title: 'Solidot Story',
      platform: 'rss',
      excerpt: 'Linux kernel update',
    })
    await toggleTopicTracking(repo, 'topic-linux', 'Linux Kernel 7.0')

    const backup = await exportMobileBackupV4(repo)
    expect(backup.version).toBe(4)
    expect(backup.source).toBe('glassnews-mobile')
    const rawBackup = JSON.stringify(backup)
    expect(rawBackup).not.toContain('apiKey')
    expect(rawBackup).not.toContain('password')

    // Import a desktop-style Backup v4 containing secrets -> secrets stripped, safe subset preserved
    const targetRepo = new InMemoryMobileRepository()
    await targetRepo.init()
    const desktopPayload = JSON.stringify({
      version: 4,
      source: 'glassnews-desktop',
      exportedAt: '2026-06-20T00:00:00.000Z',
      data: {
        settings: {
          app: {
            paperTheme: 'stone-pine',
            networkMode: 'global',
            apiKey: 'sk-should-be-stripped',
            webdavPassword: 'super-secret-password',
          },
        },
        feeds: [
          { id: 'f1', url: feedUrl, title: 'Solidot', category: 'tech', enabled: true },
          { id: 'f-bad', url: mkUrl('http', '10.0.0.5', '/rss'), title: 'Private', category: 'tech', enabled: true },
        ],
        bookmarks: backup.data.bookmarks,
        trackings: backup.data.trackings,
        readItems: ['read-item-1'],
      },
    })

    const importRes = await importMobileBackupV4(targetRepo, desktopPayload)
    expect(importRes.ok).toBe(true)
    expect(importRes.importedFeeds).toBe(1)
    expect(importRes.importedBookmarks).toBe(1)
    expect(importRes.importedTrackings).toBe(1)
    expect(importRes.importedReadItems).toBe(1)

    const loadedSettings = await targetRepo.getSettings()
    expect(loadedSettings.paperTheme).toBe('stone-pine')
    expect(loadedSettings.networkMode).toBe('global')
    expect(JSON.stringify(loadedSettings)).not.toContain('sk-should-be-stripped')
    expect(JSON.stringify(loadedSettings)).not.toContain('super-secret-password')
  })

  it('records tombstones on unbookmark/untrack and searches locally across topics & articles', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const url = mkUrl('https', 'example.com', '/rust-async')
    const added = await toggleBookmark(repo, {
      itemKey: 'bk-rust',
      url,
      title: 'Rust Async Deep Dive',
      platform: 'hn',
    })
    expect(added.bookmarked).toBe(true)

    const removed = await toggleBookmark(repo, {
      itemKey: 'bk-rust',
      url,
      title: 'Rust Async Deep Dive',
      platform: 'hn',
    })
    expect(removed.bookmarked).toBe(false)

    const tombstones = await repo.listTombstones()
    expect(tombstones.some((t) => t.entity_kind === 'bookmark' && t.entity_id === 'bk-rust')).toBe(true)

    await repo.upsertArticleCache({
      url_hash: 'h-rust',
      url,
      normalized_url: url,
      title: 'Rust Async Deep Dive',
      byline: '',
      site_name: 'Example',
      published_at: null,
      blocks_json: '[]',
      plain_text: 'Tokio runtime scheduler internals explained clearly.',
      excerpt: 'Tokio runtime',
      content_source: 'readability',
      status: 'ready',
      error_message: null,
      fetched_at: '2026-06-20T00:00:00.000Z',
      pinned_offline: 1,
    })

    const hits = await searchMobileLocal(repo, 'Tokio')
    expect(hits.articles).toHaveLength(1)
    expect(hits.articles[0]?.url_hash).toBe('h-rust')
  })
})
