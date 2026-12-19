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
    expect(backup.format).toBe('glassnews-backup')
    expect(backup.schemaVersion).toBe(4)
    expect(backup.version).toBe(4)
    expect(backup.secretFree).toBe(true)
    expect(backup.source).toBe('glassnews-mobile')
    expect(backup.data.settings.followSystemDark).toBe(false)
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

  it('imports real Desktop Backup v4 (format + schemaVersion + data.workspace) and allows unbookmarking via normalized_url', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const feedUrl = mkUrl('https', 'feeds.arstechnica.com', '/arstechnica/index')
    const savedArticleUrl = mkUrl('https', 'arstechnica.com', '/tech/2026/06/kernel/?utm_source=rss#top')
    const expectedNormUrl = mkUrl('https', 'arstechnica.com', '/tech/2026/06/kernel/?utm_source=rss')

    // Exact shape produced by electron/backup-export.ts (GlassNewsBackupV4)
    const realDesktopBackup = JSON.stringify({
      format: 'glassnews-backup',
      schemaVersion: 4,
      exportedAt: '2026-06-21T08:00:00.000Z',
      appVersion: '0.1.1',
      secretFree: true,
      manifest: { feeds: 1 },
      data: {
        settings: {
          version: 1,
          appearance: {
            paperTheme: 'ivory-carbon',
            language: 'en-US',
            followSystemDark: true,
            fontScale: 1.08,
          },
          sources: {
            networkMode: 'global',
            enabledSourcePacks: { 'ai-frontier': true, 'cn-tech-indie': false },
            enabledAdapters: { weibo: false, hn: true, bilibili: false },
          },
          storage: {
            retentionDays: 30,
          },
          translation: {
            targetLang: 'ja',
          },
          byok: {
            apiKey: 'sk-must-be-stripped-1234567890',
            bearerNote: 'Bearer secret_token_should_be_removed',
          },
        },
        workspace: {
          version: 1,
          updatedAt: '2026-06-21T07:55:00.000Z',
          savedArticles: [
            {
              id: 'desktop-saved-uuid-1',
              url: savedArticleUrl,
              title: 'Kernel 7.0 Benchmarks',
              excerpt: 'Detailed scheduler measurements',
              sourceLabel: 'Ars Technica',
              platform: 'rss',
              publishedAt: '2026-06-20T10:00:00.000Z',
              savedAt: '2026-06-20T12:00:00.000Z',
              clusterId: 'topic-kernel-7',
            },
          ],
          trackings: {
            'topic-kernel-7': {
              topicId: 'topic-kernel-7',
              status: 'watching',
              pinned: true,
              createdAt: '2026-06-20T09:00:00.000Z',
              lastChangedAt: '2026-06-21T07:00:00.000Z',
            },
            'topic-closed-1': {
              topicId: 'topic-closed-1',
              status: 'resolved',
              pinned: false,
              createdAt: '2026-06-18T09:00:00.000Z',
            },
            'topic-ignored-1': {
              topicId: 'topic-ignored-1',
              status: 'untracked',
              pinned: false,
              createdAt: '2026-06-17T09:00:00.000Z',
            },
          },
          clusterOverrides: {
            'topic-closed-1': { headline: 'Resolved Topic Headline' },
          },
        },
        evidence: {
          topics: [{ id: 'topic-kernel-7', headline: 'Linux Kernel 7.0 Release' }],
        },
        feeds: [
          { id: 'feed-ars', url: feedUrl, title: 'Ars Technica', category: 'tech', enabled: 1 },
        ],
        readItems: [{ item_key: expectedNormUrl, read_at: '2026-06-20T13:00:00.000Z' }],
      },
    })

    const res = await importMobileBackupV4(repo, realDesktopBackup)
    expect(res.ok).toBe(true)
    expect(res.importedFeeds).toBe(1)
    expect(res.importedBookmarks).toBe(1)
    expect(res.importedTrackings).toBe(2) // untracked skipped
    expect(res.importedReadItems).toBe(1)

    const settings = await repo.getSettings()
    expect(settings.paperTheme).toBe('ivory-carbon')
    expect(settings.locale).toBe('en-US')
    expect(settings.followSystemDark).toBe(true)
    expect(settings.fontScale).toBe(1.08)
    expect(settings.networkMode).toBe('global')
    expect(settings.enabledSourcePacks).toEqual(['ai-frontier'])
    expect(settings.disabledAdapters.sort()).toEqual(['bilibili', 'weibo'])
    expect(settings.retentionDays).toBe(30)
    expect(settings.defaultTranslationTarget).toBe('ja')

    const bookmarks = await repo.listBookmarks()
    expect(bookmarks).toHaveLength(1)
    expect(bookmarks[0]?.item_key).toBe(expectedNormUrl)
    expect(bookmarks[0]?.normalized_url).toBe(expectedNormUrl)

    // Unbookmark via UI convention (itemKey = normalized_url) must cleanly delete & tombstone
    const unbookmarked = await toggleBookmark(repo, {
      itemKey: expectedNormUrl,
      url: savedArticleUrl,
      title: 'Kernel 7.0 Benchmarks',
      platform: 'Ars Technica',
    })
    expect(unbookmarked.bookmarked).toBe(false)
    expect(await repo.listBookmarks()).toHaveLength(0)

    const trackings = await repo.listTopicTrackings()
    const activeTracking = trackings.find((t) => t.topic_id === 'topic-kernel-7')
    const archivedTracking = trackings.find((t) => t.topic_id === 'topic-closed-1')
    expect(activeTracking?.headline).toBe('Linux Kernel 7.0 Release')
    expect(activeTracking?.status).toBe('tracking')
    expect(activeTracking?.pinned).toBe(1)
    expect(archivedTracking?.headline).toBe('Resolved Topic Headline')
    expect(archivedTracking?.status).toBe('archived')

    // Reject unknown format
    const badFormat = await importMobileBackupV4(
      repo,
      JSON.stringify({ format: 'other-app', schemaVersion: 4, data: {} }),
    )
    expect(badFormat.ok).toBe(false)
  })
})
