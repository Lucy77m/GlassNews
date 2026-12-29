import { readModuleSource } from './module-source'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const tempRoot = mkdtempSync(join(tmpdir(), 'glassnews-newsstand-'))

vi.mock('electron', () => ({
  app: { getPath: () => tempRoot },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(`enc:${value}`, 'utf8'),
    decryptString: (buffer: Buffer) => buffer.toString('utf8').replace(/^enc:/, ''),
  },
}))

const backend = await import('../electron/backend-service')

import type { SourceAdapterStatus } from '@/contracts/backend'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import {
  buildChannelDirectory,
  channelBadgeText,
  DEFAULT_PINNED_CHANNEL_KEYS,
  filterNewsstandChannels,
  reorderPinnedChannels,
  resolveActiveChannel,
  resolveChannelArticle,
  resolveChannelAccordion,
  resolvePinnedChannels,
  seedPinnedChannels,
  togglePinnedChannel,
} from '@/lib/channel-directory'

const ROOT_DIR = resolve(__dirname, '..')

function adapterStatus(adapterId: SourceAdapterStatus['adapterId'], extra: Partial<SourceAdapterStatus> = {}): SourceAdapterStatus {
  return {
    adapterId,
    label: String(adapterId),
    networkTier: 'cn-direct',
    defaultCategory: 'hot',
    enabled: true,
    hasFullText: false,
    consecutiveFailures: 0,
    itemCount: 12,
    lastSuccessAt: '2026-12-14T09:00:00.000Z',
    ...extra,
  }
}

const enabledAllKeys = [
  ...DEFAULT_PINNED_CHANNEL_KEYS,
  'adapter:weibo',
  'adapter:bilibili',
]

afterAll(() => {
  backend.closeBackend()
  rmSync(tempRoot, { recursive: true, force: true })
})

describe('R6 channel pinning defaults', () => {
  it('seeds the six high-frequency domestic sources on first upgrade', () => {
    const seeded = seedPinnedChannels(DEFAULT_SETTINGS.navigation, enabledAllKeys)
    expect(seeded.pinnedChannels).toEqual(DEFAULT_PINNED_CHANNEL_KEYS)
    expect(seeded.pinnedChannelsSeeded).toBe(true)
  })

  it('filters seeds by currently enabled sources so no empty pin is created', () => {
    const seeded = seedPinnedChannels(DEFAULT_SETTINGS.navigation, ['adapter:zhihu', 'adapter:cls'])
    expect(seeded.pinnedChannels).toEqual(['adapter:zhihu', 'adapter:cls'])
  })

  it('never re-seeds after the user clears every pin', () => {
    const cleared = { ...seedPinnedChannels(DEFAULT_SETTINGS.navigation, enabledAllKeys), pinnedChannels: [] }
    const again = seedPinnedChannels(cleared, enabledAllKeys)
    expect(again.pinnedChannels).toEqual([])
    expect(again).toBe(cleared)
  })

  it('preserves legacy pins on upgrade while dropping disabled sources', () => {
    const legacy = { ...DEFAULT_SETTINGS.navigation, pinnedChannels: ['adapter:weibo', 'adapter:gelonghui'] }
    const seeded = seedPinnedChannels(legacy, ['adapter:weibo', 'adapter:zhihu'])
    expect(seeded.pinnedChannels).toEqual(['adapter:weibo'])
    expect(seeded.pinnedChannelsSeeded).toBe(true)
  })

  it('toggles, caps and reorders pins without touching other navigation fields', () => {
    const base = { ...DEFAULT_SETTINGS.navigation, pinnedChannels: ['adapter:cls', 'adapter:zhihu'] }
    const toggled = togglePinnedChannel(base, 'adapter:ithome')
    expect(toggled.pinnedChannels).toEqual(['adapter:cls', 'adapter:zhihu', 'adapter:ithome'])
    expect(togglePinnedChannel(toggled, 'adapter:zhihu').pinnedChannels).toEqual(['adapter:cls', 'adapter:ithome'])

    const reordered = reorderPinnedChannels(toggled, 'adapter:ithome', 'adapter:cls', 'before')
    expect(reordered.pinnedChannels).toEqual(['adapter:ithome', 'adapter:cls', 'adapter:zhihu'])
    expect(reordered.categoryOrder).toEqual(base.categoryOrder)
    // 目标不存在或原地拖拽时保持引用不变，避免无意义重渲染。
    expect(reorderPinnedChannels(toggled, 'adapter:ithome', 'missing')).toBe(toggled)
    expect(reorderPinnedChannels(toggled, 'adapter:ithome', 'adapter:ithome')).toBe(toggled)
  })

  it('caps persisted pins at 30 entries through sanitize', async () => {
    const { sanitizeNavigationSettings } = await import('@/lib/category-preferences')
    const many = Array.from({ length: 29 }, (_, index) => `adapter:src${index}`)
    const nav = sanitizeNavigationSettings({ pinnedChannels: [...many, 'rss:少数派', 'bad-key'] })
    expect(nav.pinnedChannels).toHaveLength(30)
    expect(nav.pinnedChannels).toContain('rss:少数派')
    expect(nav.pinnedChannels).not.toContain('bad-key')
    expect(sanitizeNavigationSettings({ pinnedChannelsSeeded: true }).pinnedChannelsSeeded).toBe(true)
    expect(sanitizeNavigationSettings({}).pinnedChannelsSeeded).toBeUndefined()
  })
})

describe('R6 channel directory model', () => {
  const settings: DesktopSettingsV1 = {
    ...DEFAULT_SETTINGS,
    navigation: { ...DEFAULT_SETTINGS.navigation, pinnedChannels: ['adapter:cls', 'adapter:zhihu'] },
  }
  const model = buildChannelDirectory(settings, [adapterStatus('cls'), adapterStatus('zhihu', { lastError: '超时' })], [])

  it('gives every entry a stable key, region, kind and first-character badge', () => {
    const cls = model.entries.find((entry) => entry.id === 'cls')
    expect(cls).toMatchObject({
      key: 'adapter:cls', region: 'cn', kind: 'media', badgeText: '财', hasError: false,
    })
    const zhihu = model.entries.find((entry) => entry.id === 'zhihu')
    expect(zhihu).toMatchObject({ key: 'adapter:zhihu', kind: 'hotboard', hasError: true })
  })

  it('exposes a single-source refresh URL only for real RSS feeds', () => {
    expect(model.entries.filter((entry) => entry.id !== 'rss').every((entry) => !entry.feedUrl)).toBe(true)
    const preset = model.entries.find((entry) => entry.id === 'rss')
    expect(preset?.feedUrl).toMatch(/^https?:\/\//)
    expect(preset?.media).toBeTruthy()
  })

  it('resolves pins in the user order and silently drops stale keys', () => {
    expect(resolvePinnedChannels(model.entries, ['adapter:zhihu', 'adapter:gone', 'adapter:cls'])
      .map((entry) => entry.id)).toEqual(['zhihu', 'cls'])
    expect(model.pinned.map((entry) => entry.id)).toEqual(['cls', 'zhihu'])
  })

  it('filters the newsstand by category, pinned and region without mixing 我的订阅 into hot', () => {
    expect(filterNewsstandChannels(model, 'pinned').map((entry) => entry.key))
      .toEqual(['adapter:cls', 'adapter:zhihu'])
    expect(filterNewsstandChannels(model, 'tech').every((entry) => entry.category === 'tech')).toBe(true)
    expect(filterNewsstandChannels(model, 'all', 'global')).toEqual([])
    expect(filterNewsstandChannels(model, 'mine')).toEqual([])
  })

  it('derives readable badges for Chinese and English labels', () => {
    expect(channelBadgeText('AIbase 快讯')).toBe('AI')
    expect(channelBadgeText('IT之家')).toBe('IT')
    expect(channelBadgeText('36氪快讯')).toBe('36')
    expect(channelBadgeText('Hacker News')).toBe('HN')
    expect(channelBadgeText('少数派')).toBe('少')
    expect(channelBadgeText('   ')).toBe('·')
  })

  it('opens only the active category in reader mode', () => {
    expect(resolveChannelAccordion({ mode: 'overview', activeCategory: 'tech' })).toEqual([])
    expect(resolveChannelAccordion({ mode: 'reader', activeCategory: 'tech' })).toEqual(['tech'])
    expect(resolveChannelAccordion({ mode: 'reader', activeCategory: 'tech', searching: true })).toEqual([])
    expect(resolveChannelAccordion({ mode: 'reader' })).toEqual([])
  })
})

describe('R6 channel previews batch query', () => {
  beforeEach(() => {
    backend.closeBackend()
    rmSync(join(tempRoot, 'glassnews.db'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-wal'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-shm'), { force: true })
  })

  afterEach(() => {
    backend.closeBackend()
  })

  it('returns Top 5 per channel from one query and keeps the real total', async () => {
    for (let index = 0; index < 7; index += 1) {
      const captured = await backend.captureBackendSource({
        rawInput: `https://example.test/manual-${index}\n手工素材 ${index}`,
      })
      expect(captured.ok).toBe(true)
    }
    const result = backend.listBackendChannelPreviews({
      channels: [{ platform: 'manual' }],
      limit: 5,
    })
    expect(result.previews).toHaveLength(1)
    const [preview] = result.previews
    expect(preview.platform).toBe('manual')
    expect(preview.itemCount).toBe(7)
    expect(preview.items).toHaveLength(5)
    expect(new Set(preview.items.map((item) => item.url)).size).toBe(5)
  })

  it('honours keyword muting while reporting the unfiltered total', async () => {
    for (let index = 0; index < 3; index += 1) {
      await backend.captureBackendSource({ rawInput: `https://example.test/mute-${index}\n噪声条目 ${index}` })
    }
    const result = backend.listBackendChannelPreviews({
      channels: [{ platform: 'manual' }],
      limit: 10,
      mutedKeywords: ['噪声'],
    })
    expect(result.previews[0].itemCount).toBe(3)
    expect(result.previews[0].items).toHaveLength(0)
  })

  it('returns an empty result for an empty target list without touching SQLite', () => {
    expect(backend.listBackendChannelPreviews({ channels: [] })).toMatchObject({ previews: [] })
  })

  it('keeps the preset RSS media key and newest first preview when refreshed individually', async () => {
    const feed = 'https://example.test/rss'
    const body = '<rss><channel><item><title>更早的旧文章</title><link>https://example.test/old</link>' +
      '<pubDate>2026-12-12T00:00:00Z</pubDate></item><item><title>刚发布的新文章</title>' +
      '<link>https://example.test/new</link><pubDate>2026-12-14T00:00:00Z</pubDate></item></channel></rss>'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))
    try {
      const source = { sourceLabel: '预设媒体', category: 'tech' as const, networkTier: 'cn-direct' as const }
      const [result] = await backend.syncBackendFeeds([feed], source)
      expect(result.ok).toBe(true)
      const previews = backend.listBackendChannelPreviews({
        networkMode: 'cn-direct', channels: [{ platform: 'rss', sourceLabel: source.sourceLabel }],
      }).previews
      expect(previews[0].items.map((item) => item.title)).toEqual(['刚发布的新文章', '更早的旧文章'])
      expect(backend.listBackendChannelItems({
        platform: 'rss', sourceLabel: source.sourceLabel, limit: 1, anchorUrl: 'https://example.test/new',
      }).map((item) => item.title)).toEqual(['刚发布的新文章'])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('R6 channels view contract', () => {
  it('drops the repeated platform name from reader rows and keeps the single-source refresh', () => {
    const source = readModuleSource('src/views/channels/ChannelsView.tsx')
    expect(source).not.toContain('displaySourceName(item)')
    expect(source).toContain("t('channels.backToNewsstand')")
    expect(source).toContain("t('channels.quickFilterOfKeywordsIn')")
    expect(source).toContain('onRefreshChannel(activeChannel)')
    expect(source).toContain('listChannelPreviews')
    expect(source).not.toContain('liquid-glass')
  })

  it('closes the embedded browser when returning to the newsstand', () => {
    const app = readFileSync(resolve(ROOT_DIR, 'src/app/App.tsx'), 'utf8')
    const router = readFileSync(resolve(ROOT_DIR, 'src/app/components/ActiveViewRouter.tsx'), 'utf8')
    expect(app).toContain("channelMode === 'overview'")
    expect(router).toMatch(/if \(next === 'overview'\)[\s\S]*?void readerWeb\.close\(\)/)
    expect(app).toContain('hideRailToggle={view === \'channels\' && channelMode === \'overview\'}')
  })
})

describe('exact search and newsstand targets', () => {
  it('does not substitute a different feed when the requested channel has disappeared', () => {
    const directory = buildChannelDirectory(DEFAULT_SETTINGS, [])
    const first = directory.entries[0]
    expect(first).toBeDefined()
    const sourceUrl = 'https://example.org/item'
    expect(resolveActiveChannel(directory, { channelKey: first.key, sourceUrl })).toBe(first)
    expect(resolveActiveChannel(directory, { channelKey: 'rss:removed', sourceUrl })).toBeUndefined()
    expect(resolveActiveChannel(directory, { platform: 'manual', sourceUrl })).toBeUndefined()
    expect(resolveActiveChannel(directory, null)).toBeDefined()
  })

  it('never opens the lead article instead of a filtered anchor, but lets the reader pick another', () => {
    const [lead, target] = [{ url: 'a' }, { url: 'b' }]
    expect(resolveChannelArticle([lead], [lead], 'b', 'b')).toEqual({ missingTarget: true, selectedSource: null })
    expect(resolveChannelArticle([lead], [lead], 'a', 'b').selectedSource).toBe(lead)
    expect(resolveChannelArticle([lead, target], [lead, target], 'b', 'b').selectedSource).toBe(target)
    expect(resolveChannelArticle([lead], [lead], null).selectedSource).toBe(lead)
  })
})
