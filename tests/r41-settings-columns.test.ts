import { describe, expect, it } from 'vitest'
import { LEGACY_SETTINGS_TARGETS, SETTINGS_GROUP_ANCHORS, resolveSettingsTarget, settingsGroupForAnchor } from '@/components/settings/settings-navigation-map'
import { SETTINGS_SEARCH_ENTRIES } from '@/components/settings/settings-search-index'
import { averageQualityRates, observedSourceRows, staleRssKeys } from '@/components/settings/sections/sources/source-health-insights'
import { sourceUrlKey } from '@/lib/source-url-key'
import { SETTINGS_SECTIONS } from '@/settings/schema'

describe('R41 five settings columns', () => {
  it('opens every old section name in the column that took it over, at an anchor search knows', () => {
    expect(SETTINGS_SECTIONS.map((item) => item.id)).toEqual(['appearance', 'sources', 'byok', 'automation', 'diagnostics'])
    for (const { id } of SETTINGS_SECTIONS) expect(resolveSettingsTarget(id)).toEqual({ section: id })
    expect(resolveSettingsTarget('reading').section).toBe('appearance')
    expect(resolveSettingsTarget('shortcuts').section).toBe('automation')
    expect(resolveSettingsTarget('agent').section).toBe('automation')
    expect(settingsGroupForAnchor(resolveSettingsTarget('agent').anchor)).toBe('automation-advanced')
    for (const { section, anchor } of Object.values(LEGACY_SETTINGS_TARGETS)) {
      expect(SETTINGS_SEARCH_ENTRIES.find((entry) => entry.anchor === anchor)?.section).toBe(section)
    }
  })

  it('keeps each folded anchor in the column its group belongs to', () => {
    for (const [group, anchors] of Object.entries(SETTINGS_GROUP_ANCHORS)) {
      const column = group.split('-')[0]
      for (const anchor of anchors) {
        expect(SETTINGS_SEARCH_ENTRIES.find((entry) => entry.anchor === anchor)?.section, anchor).toBe(column)
      }
    }
  })
})

describe('R41 source quality overview', () => {
  const rows = observedSourceRows({
    cnRssFeeds: [{ url: 'https://a.example/feed', label: '停更源' }, { url: 'https://b.example/feed', label: '正常源' }],
    globalRssFeeds: [], customRssUrls: ['https://c.example/feed'], enabledAdapterIds: ['weibo'],
  } as Parameters<typeof observedSourceRows>[0], [], [])

  it('finds stale feeds from stored articles or a fresh probe, never a core platform', () => {
    const stored = [
      { platform: 'rss', sourceLabel: '停更源', stale: true },
      { platform: 'rss', sourceLabel: '正常源', stale: false },
      { platform: 'weibo', sourceLabel: '微博', stale: true },
    ] as Parameters<typeof staleRssKeys>[1]
    expect([...staleRssKeys(rows, stored)]).toEqual([sourceUrlKey('https://a.example/feed')])
    const probed = [{ targetType: 'rss', url: 'https://c.example/feed', stale: true }] as Parameters<typeof staleRssKeys>[2]
    expect([...staleRssKeys(rows, [], probed)]).toEqual([sourceUrlKey('https://c.example/feed')])
  })

  it('weights rates by articles read and reports no sample as unknown instead of 0%', () => {
    expect(averageQualityRates([])).toEqual({ readability: null, wall: null })
    expect(averageQualityRates([
      { readabilityRate: 1, wallRate: 0, readabilitySamples: 3 },
      { readabilityRate: 0, wallRate: 1, readabilitySamples: 1 },
      { readabilityRate: 0.5, readabilitySamples: 0 },
    ])).toEqual({ readability: 0.75, wall: 0.25 })
  })
})
