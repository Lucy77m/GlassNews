import { readModuleSource } from './module-source'
import { existsSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { collectBatchReadKeys } from '../electron/backend/batch-triage'
import { migrateDatabase } from '../electron/backend/database'
import { assignFeedUrlToGroup, listFeedGroups } from '../electron/backend/feed-groups'
import { parseZhihuDailyStories } from '../electron/backend/sources/cn/zhihu-daily'
import { listRegisteredAdapters } from '../electron/backend/sources/desktop-registry'
import { listSourcePacks } from '../electron/mcp/handlers/automation'
import { buildSyncAllOptionsFromSettings } from '../electron/background-sync'
import { DEFAULT_SETTINGS } from '../src/settings/defaults'
import { ALL_ADAPTER_CATALOG } from '../src/settings/schema'
import { SOURCE_PACKS, SOURCE_PACK_IDS, allPackSourceIds } from '../src/contracts/desktop-source-packs'
import {
  SOURCE_DIRECTORY,
  filterSourceDirectory,
  getDirectoryEntryById,
  getSourceCapabilitiesByUrl,
  isDirectorySourceSubscribed,
  subscribeDirectorySource,
  unsubscribeDirectorySource,
  type DirectorySettingsShape,
  type SourceDirectoryEntry,
} from '../src/contracts/desktop-source-directory'
import { buildChannelDirectory } from '../src/lib/channel-directory'

const root = pathToFileURL(`${process.cwd()}/`)
const read = (relative: string) => readFileSync(new URL(relative, root), 'utf8')
const lineCount = (relative: string) => read(relative).replace(/\r\n/g, '\n').trimEnd().split('\n').length

describe('R22 W3 · dual-track source packs and Zhihu Daily', () => {
  it('ships 11 opt-in packs split across cn-direct and global without touching defaults', () => {
    expect(SOURCE_PACKS).toHaveLength(11)
    expect(SOURCE_PACKS.map((pack) => pack.id)).toEqual(SOURCE_PACK_IDS)
    const cnPacks = SOURCE_PACKS.filter((pack) => pack.networkMode === 'cn-direct')
    const globalPacks = SOURCE_PACKS.filter((pack) => pack.networkMode === 'global')
    expect(cnPacks.map((pack) => pack.id)).toEqual(['cn-tech-indie', 'cn-business-macro', 'cn-culture-community'])
    expect(globalPacks).toHaveLength(8)
    for (const pack of SOURCE_PACKS) {
      for (const feed of pack.feeds) {
        expect(feed.url.startsWith('https://'), feed.url).toBe(true)
      }
    }
    const ids = allPackSourceIds()
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(expect.arrayContaining(['pack-cn-cnblogs', 'pack-cn-jiemian', 'pack-cn-douban-movie', 'pack-gl-techcrunch', 'zhihu_daily']))
  })

  it('registers zhihu_daily as a cn-direct opt-in adapter with zero-login JSON parsing', async () => {
    const cnAdapters = listRegisteredAdapters('cn-direct')
    expect(cnAdapters).toHaveLength(29)
    expect(cnAdapters.filter((adapter) => adapter.defaultEnabled)).toHaveLength(24)
    expect(cnAdapters.find((adapter) => adapter.id === 'zhihu_daily')).toMatchObject({
      label: '知乎日报',
      networkTier: 'cn-direct',
      defaultCategory: 'culture',
      defaultEnabled: false,
      hasFullText: false,
      packId: 'cn-culture-community',
    })
    const items = parseZhihuDailyStories({
      date: '20261217',
      top_stories: [
        { id: 1, title: '头图 &amp; 焦点', hint: '头图推荐', ga_prefix: '1217', type: 0 },
      ],
      stories: [
        { id: 1, title: '重复头图应去重', hint: 'duplicate', ga_prefix: '1217', type: 0 },
        { id: 2, title: '第二篇知乎日报', hint: '2 分钟阅读', ga_prefix: '1217', type: 0 },
        { id: '', title: '缺少 ID' },
      ],
    })
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      externalId: '1',
      title: '头图 & 焦点',
      excerpt: '头图推荐',
      url: 'https://daily.zhihu.com/story/1',
      sourceRank: 1,
    })
    expect(items[1]).toMatchObject({
      externalId: '2',
      title: '第二篇知乎日报',
      url: 'https://daily.zhihu.com/story/2',
      sourceRank: 2,
    })
    expect(items.every((item) => item.publishedAt === undefined)).toBe(true)
    expect(read('electron/backend/domain-guard.ts')).toContain("zhihu_daily: { domains: ['zhihu.com'] }")
    expect(read('electron/backend/time-provenance.ts')).toContain("'zhihu_daily'")
  })

  it('applies cn-direct packs in both modes and global packs only in global mode without mutating networkMode', () => {
    const raw = (networkMode: string, enabledSourcePacks: Record<string, boolean>, extra: Record<string, unknown> = {}) => ({
      sources: {
        networkMode,
        enabledAdapters: { hn: false },
        cnRssPresets: [],
        globalRssPresets: [],
        enabledSourcePacks,
        disabledPackSources: [],
        ...extra,
      },
    })

    const cnDirect = raw('cn-direct', {
      'cn-tech-indie': true,
      'cn-culture-community': true,
      'global-tech-engineering': true,
    })
    const cnOptions = buildSyncAllOptionsFromSettings(cnDirect)
    expect(cnOptions.networkMode).toBe('cn-direct')
    expect((cnOptions.cnRssFeeds ?? []).map((feed) => feed.url)).toEqual(expect.arrayContaining([
      'https://feed.cnblogs.com/blog/sitehome/rss',
      'https://www.douban.com/feed/review/movie',
    ]))
    expect((cnOptions.cnRssFeeds ?? []).map((feed) => feed.url)).not.toContain('https://sspai.com/feed')
    expect(cnOptions.enabledAdapterIds).toContain('zhihu_daily')
    expect(cnOptions.enabledAdapterIds).not.toContain('hf_papers')
    expect(cnOptions.globalRssFeeds ?? []).toHaveLength(0)
    expect((cnOptions.cnRssFeeds ?? []).some((feed) => feed.url.includes('techcrunch.com'))).toBe(false)
    expect((cnDirect.sources as { networkMode: string }).networkMode).toBe('cn-direct')

    const globalOpts = buildSyncAllOptionsFromSettings(raw('global', {
      'cn-tech-indie': true,
      'global-tech-engineering': true,
      'global-security-infra': true,
    }, { disabledPackSources: ['pack-cn-cnblogs', 'pack-gl-krebs'] }))
    expect(globalOpts.networkMode).toBe('global')
    const cnUrls = (globalOpts.cnRssFeeds ?? []).map((feed) => feed.url)
    const globalUrls = (globalOpts.globalRssFeeds ?? []).map((feed) => feed.url)
    expect(cnUrls).toContain('https://www.solidot.org/index.rss')
    expect(cnUrls).not.toContain('https://feed.cnblogs.com/blog/sitehome/rss')
    expect(cnUrls).not.toContain('https://sspai.com/feed')
    expect(globalUrls).toContain('https://techcrunch.com/feed/')
    expect(globalUrls).toContain('https://www.schneier.com/feed/atom/')
    expect(globalUrls).not.toContain('https://krebsonsecurity.com/feed/')

    const zhihuDisabled = buildSyncAllOptionsFromSettings(raw('cn-direct', {
      'cn-culture-community': true,
    }, { disabledPackSources: ['zhihu_daily'] }))
    expect(zhihuDisabled.enabledAdapterIds).not.toContain('zhihu_daily')
  })

  it('exposes honest availability per pack in MCP list_source_packs during cn-direct mode', () => {
    const host = {
      getSettings: () => ({
        sources: {
          networkMode: 'cn-direct',
          enabledSourcePacks: { 'cn-tech-indie': true, 'global-tech-engineering': true },
        },
      }),
    } as unknown as Parameters<typeof listSourcePacks>[0]
    const data = listSourcePacks(host) as {
      currentNetworkMode: string
      availableInCurrentNetworkMode: boolean
      count: number
      note?: string
      packs: Array<{ id: string; networkMode: string; enabled: boolean; availableInCurrentNetworkMode: boolean }>
    }
    expect(data.currentNetworkMode).toBe('cn-direct')
    expect(data.availableInCurrentNetworkMode).toBe(true)
    expect(data.count).toBe(11)
    expect(data.note).toContain('cn-direct')
    expect(data.packs.find((pack) => pack.id === 'cn-tech-indie')).toMatchObject({
      networkMode: 'cn-direct',
      enabled: true,
      availableInCurrentNetworkMode: true,
    })
    expect(data.packs.find((pack) => pack.id === 'global-tech-engineering')).toMatchObject({
      networkMode: 'global',
      enabled: true,
      availableInCurrentNetworkMode: false,
    })
  })
})

describe('R22 W3 · verified source directory contract', () => {
  it('lists at least 60 unique https sources that cover every new pack feed', () => {
    expect(SOURCE_DIRECTORY.length).toBeGreaterThanOrEqual(60)
    const ids = SOURCE_DIRECTORY.map((entry) => entry.id)
    const urls = SOURCE_DIRECTORY.map((entry) => entry.url)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(urls).size).toBe(urls.length)
    const packIds = new Set(SOURCE_PACK_IDS)
    const tiers = new Set(['cn-direct', 'global'])
    const categories = new Set(['ai', 'tech', 'finance', 'society', 'culture', 'sports', 'hot'])
    const languages = new Set(['zh', 'en', 'ja', 'ko'])
    const capabilities = new Set(['comments', 'podcast', 'fulltext', 'official'])
    for (const entry of SOURCE_DIRECTORY) {
      expect(entry.url.startsWith('https://'), entry.id).toBe(true)
      expect(tiers.has(entry.networkTier), entry.id).toBe(true)
      expect(categories.has(entry.category), entry.id).toBe(true)
      expect(languages.has(entry.language), entry.id).toBe(true)
      expect(entry.label.trim().length, entry.id).toBeGreaterThan(0)
      expect(entry.description.trim().length, entry.id).toBeGreaterThan(0)
      if (entry.packId) expect(packIds.has(entry.packId), entry.id).toBe(true)
      for (const cap of entry.capabilities) expect(capabilities.has(cap), entry.id).toBe(true)
      expect(new Set(entry.capabilities).size).toBe(entry.capabilities.length)
    }
    const directoryUrls = new Set(urls)
    const newPackIds = new Set([
      'cn-tech-indie', 'cn-business-macro', 'cn-culture-community',
      'global-tech-engineering', 'global-security-infra', 'global-world-design-gaming',
    ])
    let newPackFeedCount = 0
    for (const pack of SOURCE_PACKS) {
      if (!newPackIds.has(pack.id)) continue
      for (const feed of pack.feeds) {
        newPackFeedCount += 1
        expect(directoryUrls.has(feed.url), `${pack.id}:${feed.url}`).toBe(true)
        const entry = SOURCE_DIRECTORY.find((item) => item.url === feed.url)
        expect(entry?.packId, feed.url).toBe(pack.id)
        expect(entry?.networkTier, feed.url).toBe(pack.networkMode)
      }
    }
    expect(newPackFeedCount).toBeGreaterThanOrEqual(30)
    expect(new Set(SOURCE_DIRECTORY.map((entry) => entry.packId).filter(Boolean))).toEqual(newPackIds)
    expect(getDirectoryEntryById('dir-cn-cnblogs')?.url).toBe('https://feed.cnblogs.com/blog/sitehome/rss')
    expect(getSourceCapabilitiesByUrl('https://hnrss.org/frontpage')).toContain('comments')
    expect(getSourceCapabilitiesByUrl('https://unknown.example/feed')).toEqual([])
    expect(SOURCE_DIRECTORY.filter((entry) => entry.capabilities.includes('comments')).length).toBeGreaterThanOrEqual(3)
    expect(SOURCE_DIRECTORY.filter((entry) => entry.capabilities.includes('podcast')).length).toBeGreaterThanOrEqual(8)
  })

  it('ships a 100% passing probe lock covering adapters, packs and every directory source', () => {
    const report = JSON.parse(read('tests/fixtures/sources-probe.json')) as Array<{
      id: string
      url: string
      tier: string
      pass: boolean
      packId?: string
      directoryId?: string
    }>
    expect(report.length).toBe(237)
    expect(report.filter((row) => !row.pass)).toEqual([])
    const acceptedByUrl = new Set(report.map((row) => row.url))
    const acceptedById = new Set(report.map((row) => row.id))
    expect(acceptedById.has('zhihu_daily')).toBe(true)
    for (const adapter of listRegisteredAdapters()) expect(acceptedById.has(adapter.id), adapter.id).toBe(true)
    for (const { cnRssPresets, globalRssPresets } of [DEFAULT_SETTINGS.sources]) {
      for (const preset of [...cnRssPresets, ...globalRssPresets]) {
        expect(acceptedByUrl.has(preset.url), preset.label).toBe(true)
      }
    }
    for (const pack of SOURCE_PACKS) {
      for (const feed of pack.feeds) {
        const row = report.find((item) => item.id === feed.id)
        expect(row?.pass, feed.id).toBe(true)
        expect(row?.tier, feed.id).toBe(pack.networkMode)
        expect(row?.packId, feed.id).toBe(pack.id)
      }
    }
    for (const entry of SOURCE_DIRECTORY) {
      const row = report.find((item) => item.directoryId === entry.id)
      expect(row?.pass, entry.id).toBe(true)
      expect(row?.tier, entry.id).toBe(entry.networkTier)
    }
  })

  it('filters directory entries by keyword, tier, category, capability and language', () => {
    expect(filterSourceDirectory(SOURCE_DIRECTORY, { query: 'solidot' }).map((entry) => entry.id)).toContain('dir-cn-solidot')
    const cnOnly = filterSourceDirectory(SOURCE_DIRECTORY, { tier: 'cn-direct' })
    expect(cnOnly.length).toBeGreaterThan(0)
    expect(cnOnly.every((entry) => entry.networkTier === 'cn-direct')).toBe(true)
    const podcasts = filterSourceDirectory(SOURCE_DIRECTORY, { capability: 'podcast' })
    expect(podcasts.every((entry) => entry.capabilities.includes('podcast'))).toBe(true)
    const financeGlobal = filterSourceDirectory(SOURCE_DIRECTORY, { tier: 'global', category: 'finance' })
    expect(financeGlobal.every((entry) => entry.networkTier === 'global' && entry.category === 'finance')).toBe(true)
    const ja = filterSourceDirectory(SOURCE_DIRECTORY, { language: 'ja' })
    expect(ja.length).toBeGreaterThan(0)
    expect(ja.every((entry) => entry.language === 'ja')).toBe(true)
    expect(filterSourceDirectory(SOURCE_DIRECTORY, { query: 'no-such-source-zzzz' })).toEqual([])
  })

  it('offers The Stack as a distinct opt-in source without rewriting existing Register subscriptions', () => {
    const oldUrl = 'https://www.theregister.com/headlines.atom'
    const entry = getDirectoryEntryById('dir-gl-thestack')!
    expect(entry).toMatchObject({
      label: 'The Stack', url: 'https://www.thestack.technology/rss/',
      networkTier: 'global', category: 'tech', language: 'en', capabilities: ['fulltext'],
    })
    expect(getDirectoryEntryById('dir-gl-theregister')).toBeUndefined()
    expect(isDirectorySourceSubscribed(DEFAULT_SETTINGS, entry)).toBe(false)

    const legacy: DirectorySettingsShape = {
      sources: {
        ...DEFAULT_SETTINGS.sources,
        globalRssPresets: [
          ...DEFAULT_SETTINGS.sources.globalRssPresets,
          { id: 'dir-gl-theregister', label: 'The Register', url: oldUrl, category: 'tech', enabled: true },
        ],
      },
    }
    expect(isDirectorySourceSubscribed(legacy, entry)).toBe(false)
    const updated = subscribeDirectorySource(legacy, entry)
    expect(updated.sources.globalRssPresets.find((preset) => preset.id === 'dir-gl-theregister'))
      .toMatchObject({ label: 'The Register', url: oldUrl, enabled: true })
    expect(isDirectorySourceSubscribed(updated, entry)).toBe(true)
  })

  it('subscribes and unsubscribes idempotently across presets, custom URLs and new entries', () => {
    const entryA: SourceDirectoryEntry = {
      id: 'dir-test-a', label: 'A', url: 'https://a.example/feed', description: 'a',
      networkTier: 'cn-direct', category: 'tech', language: 'zh', capabilities: ['fulltext'],
    }
    const entryB: SourceDirectoryEntry = {
      id: 'dir-test-b', label: 'B', url: 'https://b.example/feed', description: 'b',
      networkTier: 'global', category: 'tech', language: 'en', capabilities: [],
    }
    const entryCustom: SourceDirectoryEntry = {
      id: 'dir-test-c', label: 'C', url: 'https://c.example/feed', description: 'c',
      networkTier: 'global', category: 'tech', language: 'en', capabilities: [],
    }
    const base: DirectorySettingsShape = {
      sources: {
        cnRssPresets: [{ id: 'preset-a', label: 'A', url: 'https://a.example/feed', category: 'tech', enabled: false }],
        globalRssPresets: [{ id: 'preset-b', label: 'B', url: 'https://b.example/feed', category: 'tech', enabled: true }],
        customRssUrls: ['https://c.example/feed'],
        disabledCustomRssUrls: ['https://c.example/feed'],
      },
    }
    expect(isDirectorySourceSubscribed(base, entryA)).toBe(false)
    const enabledA = subscribeDirectorySource(base, entryA)
    expect(enabledA.sources.cnRssPresets).toHaveLength(1)
    expect(enabledA.sources.cnRssPresets[0]?.enabled).toBe(true)
    expect(isDirectorySourceSubscribed(enabledA, entryA)).toBe(true)
    expect(subscribeDirectorySource(enabledA, entryA)).toBe(enabledA)
    const disabledA = unsubscribeDirectorySource(enabledA, entryA)
    expect(disabledA.sources.cnRssPresets[0]?.enabled).toBe(false)

    expect(isDirectorySourceSubscribed(base, entryB)).toBe(true)
    expect(unsubscribeDirectorySource(base, entryB).sources.globalRssPresets[0]?.enabled).toBe(false)
    expect(subscribeDirectorySource(base, entryB)).toBe(base)

    expect(isDirectorySourceSubscribed(base, entryCustom)).toBe(false)
    const enabledCustom = subscribeDirectorySource(base, entryCustom)
    expect(enabledCustom.sources.disabledCustomRssUrls).toEqual([])
    expect(enabledCustom.sources.customRssUrls).toEqual(['https://c.example/feed'])
    expect(isDirectorySourceSubscribed(enabledCustom, entryCustom)).toBe(true)
    const disabledCustom = unsubscribeDirectorySource(enabledCustom, entryCustom)
    expect(disabledCustom.sources.disabledCustomRssUrls).toEqual(['https://c.example/feed'])

    const newEntry: SourceDirectoryEntry = {
      id: 'dir-new-source', label: 'New', url: 'https://new.example/feed', description: 'new',
      networkTier: 'cn-direct', category: 'ai', language: 'zh', capabilities: [],
    }
    const added = subscribeDirectorySource(base, newEntry)
    expect(added.sources.cnRssPresets).toHaveLength(2)
    expect(added.sources.cnRssPresets[1]).toEqual({
      id: 'dir-new-source', label: 'New', url: 'https://new.example/feed', category: 'ai', enabled: true,
    })
    const addedAgain = subscribeDirectorySource(added, newEntry)
    expect(addedAgain.sources.cnRssPresets).toHaveLength(2)
    const removedNew = unsubscribeDirectorySource(addedAgain, newEntry)
    expect(removedNew.sources.cnRssPresets).toHaveLength(2)
    expect(removedNew.sources.cnRssPresets[1]?.enabled).toBe(false)
  })

  it('derives capabilities in the channel directory without leaking global packs into cn-direct', () => {
    const base = {
      ...DEFAULT_SETTINGS,
      sources: {
        ...DEFAULT_SETTINGS.sources,
        networkMode: 'global' as const,
        cnRssPresets: [{ id: 'hnrss-test', label: 'HN', url: 'https://hnrss.org/frontpage', category: 'tech' as const, enabled: true }],
        globalRssPresets: [],
        customRssUrls: ['https://feed.cnblogs.com/blog/sitehome/rss'],
        disabledCustomRssUrls: [],
      },
    }
    const model = buildChannelDirectory(base, [], [])
    expect(model.entries.find((entry) => entry.feedUrl === 'https://hnrss.org/frontpage')?.capabilities).toEqual(['comments'])
    const custom = model.customSubscriptions.find((entry) => entry.feedUrl === 'https://feed.cnblogs.com/blog/sitehome/rss')
    expect(custom?.capabilities).toEqual(['fulltext'])

    const cnSettings = {
      ...DEFAULT_SETTINGS,
      sources: {
        ...DEFAULT_SETTINGS.sources,
        networkMode: 'cn-direct' as const,
        cnRssPresets: [],
        globalRssPresets: [],
        customRssUrls: [],
        enabledSourcePacks: { 'cn-tech-indie': true, 'cn-culture-community': true, 'global-tech-engineering': true },
      },
    }
    const cnModel = buildChannelDirectory(cnSettings, [], [])
    const cnblogs = cnModel.entries.find((entry) => entry.feedUrl === 'https://feed.cnblogs.com/blog/sitehome/rss')
    expect(cnblogs).toMatchObject({ packId: 'cn-tech-indie' })
    expect(cnblogs?.capabilities).toEqual(['fulltext'])
    expect(cnModel.entries.some((entry) => entry.feedUrl === 'https://sspai.com/feed')).toBe(false)
    expect(cnModel.entries.find((entry) => entry.id === 'zhihu_daily')).toMatchObject({ packId: 'cn-culture-community' })
    expect(cnModel.entries.some((entry) => entry.packId === 'global-tech-engineering')).toBe(false)

    const globalSettings = {
      ...cnSettings,
      sources: { ...cnSettings.sources, networkMode: 'global' as const },
    }
    const globalModel = buildChannelDirectory(globalSettings, [], [])
    expect(globalModel.entries.find((entry) => entry.feedUrl === 'https://techcrunch.com/feed/')?.packId).toBe('global-tech-engineering')
    expect(globalModel.entries.some((entry) => entry.feedUrl === 'https://feed.cnblogs.com/blog/sitehome/rss')).toBe(true)

    const catalogIds = ALL_ADAPTER_CATALOG.map((item) => item.id as string)
    expect(catalogIds).not.toContain('zhihu_daily')
  })
})

describe('R22 W3 · feed folders, batch folder read and UI wiring', () => {
  it('lists nested feed_groups paths, assigns feeds idempotently and rejects unsafe input', () => {
    const db = new DatabaseSync(':memory:')
    migrateDatabase(db)
    const now = '2026-12-17T12:00:00.000Z'
    db.prepare(`INSERT INTO feed_groups (id, name, parent_id, sort_order, source, created_at, updated_at)
      VALUES ('g-root', '技术', NULL, 0, 'manual', ?, ?)`).run(now, now)
    const created = assignFeedUrlToGroup(db, { feedUrl: 'https://sspai.com/feed', feedTitle: '少数派', groupName: '前端', parentId: 'g-root' }, now)
    expect(created.ok).toBe(true)
    expect(created.groupPath).toBe('技术 / 前端')
    expect(created.groupId).toMatch(/^manual:/)
    const again = assignFeedUrlToGroup(db, { feedUrl: 'https://sspai.com/feed', feedTitle: '少数派', groupName: '前端', parentId: 'g-root' }, now)
    expect(again.ok).toBe(true)
    expect(again.groupId).toBe(created.groupId)
    const rootGroup = assignFeedUrlToGroup(db, { feedUrl: 'https://solidot.org/index.rss', groupName: '技术' }, now)
    expect(rootGroup).toMatchObject({ ok: true, groupId: 'g-root', groupPath: '技术' })
    const updatedTitle = assignFeedUrlToGroup(db, {
      feedUrl: 'https://sspai.com/feed', feedTitle: '少数派 · 新标题', groupId: created.groupId,
    }, now)
    expect(updatedTitle.ok).toBe(true)

    expect(assignFeedUrlToGroup(db, { feedUrl: 'javascript:alert(1)', groupId: 'g-root' })).toEqual({ ok: false, error: 'invalid_url' })
    expect(assignFeedUrlToGroup(db, { feedUrl: 'https://a.example/feed', groupId: 'missing' })).toEqual({ ok: false, error: 'group_not_found' })
    expect(assignFeedUrlToGroup(db, { feedUrl: 'https://a.example/feed', groupName: 'x', parentId: 'missing' })).toEqual({ ok: false, error: 'parent_not_found' })
    expect(assignFeedUrlToGroup(db, { feedUrl: 'https://a.example/feed' })).toEqual({ ok: false, error: 'group_required' })

    const listed = listFeedGroups(db)
    expect(listed.groups.map((group) => group.id)).toEqual(expect.arrayContaining(['g-root', created.groupId!]))
    const root = listed.groups.find((group) => group.id === 'g-root')
    expect(root).toMatchObject({ name: '技术', path: '技术', depth: 0, memberCount: 1 })
    expect(root?.members).toEqual([{ feedUrl: 'https://solidot.org/index.rss', feedTitle: 'https://solidot.org/index.rss' }])
    const sspaiGroup = listed.groups.find((group) => group.id === created.groupId)
    expect(sspaiGroup).toMatchObject({
      name: '前端', parentId: 'g-root', path: '技术 / 前端', depth: 1, memberCount: 1,
    })
    expect(sspaiGroup?.members).toEqual([{ feedUrl: 'https://sspai.com/feed', feedTitle: '少数派 · 新标题' }])

    db.prepare(`INSERT INTO feed_groups (id, name, parent_id, sort_order, source, created_at, updated_at)
      VALUES ('child-cycle', '循环', 'g-root', 1, 'manual', ?, ?)`).run(now, now)
    db.prepare(`UPDATE feed_groups SET parent_id = 'child-cycle' WHERE id = 'g-root'`).run()
    const cyclic = listFeedGroups(db)
    expect(cyclic.groups.map((group) => group.id)).toEqual(expect.arrayContaining(['g-root', 'child-cycle', created.groupId!]))
    db.close()
  })

  it('resolves feedUrls batch mark-read through feeds and feed_sources joins', () => {
    const db = new DatabaseSync(':memory:')
    db.exec(`
      CREATE TABLE sources (id TEXT PRIMARY KEY, url TEXT NOT NULL);
      CREATE TABLE feeds (id TEXT PRIMARY KEY, url TEXT NOT NULL);
      CREATE TABLE feed_sources (feed_id TEXT NOT NULL, source_id TEXT NOT NULL);
      INSERT INTO sources (id, url) VALUES ('s1', 'https://sspai.com/post/1'), ('s2', 'https://other.example/post/1'), ('s3', 'https://sspai.com/post/2');
      INSERT INTO feeds (id, url) VALUES ('f1', 'https://sspai.com/feed'), ('f2', 'https://other.example/feed');
      INSERT INTO feed_sources (feed_id, source_id) VALUES ('f1', 's1'), ('f1', 's3'), ('f2', 's2');
    `)
    const keys = collectBatchReadKeys(db, { scope: 'channel', feedUrls: ['https://sspai.com/feed', 'https://missing.example/feed'] })
    expect(keys.sort()).toEqual(['url:https://sspai.com/post/1', 'url:https://sspai.com/post/2'])
    db.close()
  })

  it('wires directory panel, newsstand folders, folder sync and folder read actions into the UI', () => {
    const directoryPanel = read('src/components/settings/sections/sources/SourceDirectoryPanel.tsx')
    expect(directoryPanel).toContain('filterSourceDirectory')
    expect(directoryPanel).toContain('subscribeDirectorySource')
    expect(directoryPanel).toContain('unsubscribeDirectorySource')
    expect(directoryPanel).toContain('feedGroups.assign')
    expect(directoryPanel).toContain('data-directory-entry')
    expect(directoryPanel).toContain('data-source-capability')
    expect(directoryPanel).not.toContain('data-glass-host')
    expect(directoryPanel).not.toContain('dangerouslySetInnerHTML')
    expect(read('src/components/settings/sections/SourcesSection.tsx')).toContain('<SourceDirectoryPanel')

    const overview = read('src/views/channels/NewsstandOverview.tsx')
    expect(overview).toContain('data-feed-folder')
    expect(overview).toContain('data-source-capability')
    expect(overview).toContain('r22.newsstand.syncFolder')
    expect(overview).toContain('r22.newsstand.markFolderRead')
    expect(overview).toContain('r22.newsstand.openDirectory')
    expect(overview).not.toContain('data-glass-host')

    const channels = readModuleSource('src/views/channels/ChannelsView.tsx')
    expect(channels).toContain('getR22Bridge')
    expect(channels).toContain('feedGroups.list')
    expect(channels).toContain('batchMarkRead')
    expect(channels).toContain('feedUrls')
    expect(channels).toContain('SourceDirectoryPanel')
    expect(channels).not.toContain('data-glass-host')
    expect(read('src/app/hooks/useBackendSync.ts')).toContain('syncFolderFeeds')
    expect(read('electron/backend/batch-triage.ts')).toContain('JOIN feed_sources')
    expect(read('scripts/probe-sources.mjs')).toContain('SOURCE_DIRECTORY')
    expect(read('scripts/probe-sources.mjs')).toContain('tier: pack.networkMode')
  })

  it('keeps r22 locale keys equivalent across four languages and clears new key inventories', () => {
    const locales = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const
    const maps = locales.map((locale) => {
      const source = read(`src/i18n/locales/${locale}/r22.ts`)
      const map = new Map<string, string>()
      for (const match of source.matchAll(/'([^']+)':\s*'((?:[^'\\]|\\.)*)'/g)) map.set(match[1], match[2])
      return map
    })
    const keys = [...maps[0].keys()].sort()
    expect(keys.length).toBeGreaterThanOrEqual(70)
    for (let i = 1; i < maps.length; i += 1) {
      expect([...maps[i].keys()].sort(), locales[i]).toEqual(keys)
    }
    const placeholderSets = (value: string) => [...value.matchAll(/\{([a-zA-Z0-9]+)\}/g)].map((match) => match[1]).sort().join(',')
    for (const key of keys) {
      const reference = placeholderSets(maps[0].get(key) ?? '')
      for (const map of maps) {
        const value = map.get(key)?.trim() ?? ''
        expect(value, key).toBeTruthy()
        expect(placeholderSets(value), key).toBe(reference)
      }
    }
    for (const key of [
      'r22.directory.title',
      'r22.directory.filterTier',
      'r22.directory.capComments',
      'r22.newsstand.folders',
      'r22.newsstand.folderFilterAria',
      'r22.newsstand.syncFolder',
      'r22.newsstand.markFolderRead',
      'r22.packs.cnTechIndie',
      'r22.packs.zhihuDaily',
    ]) {
      expect(keys, key).toContain(key)
    }
    const cjk = /[\u4e00-\u9fff]/
    for (const locale of ['en-US', 'ko-KR'] as const) {
      const map = maps[locales.indexOf(locale)]
      for (const [key, value] of map) {
        expect(cjk.test(value), `${locale}:${key}`).toBe(false)
      }
    }
  })

  it('honours the R22 line limits and keeps directory UI free of glass hosts', () => {
    expect(lineCount('electron/main.ts')).toBeLessThanOrEqual(350)
    expect(lineCount('electron/backend-service.ts')).toBeLessThanOrEqual(250)
    expect(lineCount('src/app/App.tsx')).toBeLessThanOrEqual(450)
    expect(lineCount('src/components/reader/ArticleReaderPane.tsx')).toBeLessThanOrEqual(500)
    expect(lineCount('src/components/settings/sections/SourcesSection.tsx')).toBeLessThanOrEqual(420)
    expect(lineCount('src/views/swarm/SwarmView.tsx')).toBeLessThanOrEqual(380)
    if (existsSync(new URL('docs/assets/social-preview.miora', root))) {
      expect(read('docs/assets/social-preview.miora').length).toBeGreaterThan(0)
    }
  })
})
