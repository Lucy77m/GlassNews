import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/settings/constants'
import { sanitizeSettings } from '@/settings/sanitize-settings'
import {
  MAX_CATEGORY_EXCLUSIONS,
  isCurationCategoryKey,
  isCurationSourceKey,
  sanitizeCategoryExclusions,
  sanitizeCurationSourceKeys,
} from '@/core/personal-curation-key-pure'
import {
  clearPersonalRuleGroup, personalRuleRows, removePersonalRule,
} from '@/components/settings/sections/sources/personal-curation-rules'
import { SETTINGS_SEARCH_ENTRIES } from '@/components/settings/settings-search-index'
import { groupForSourcesAnchor } from '@/components/settings/sections/sources/useSourcesAccordion'
import { r30CurationSettings as zh } from '@/i18n/locales/zh-CN/r30-curation-settings'
import { r30CurationSettings as en } from '@/i18n/locales/en-US/r30-curation-settings'
import { r30CurationSettings as ja } from '@/i18n/locales/ja-JP/r30-curation-settings'
import { r30CurationSettings as ko } from '@/i18n/locales/ko-KR/r30-curation-settings'

describe('R30 personal rules persisted by optional desktop SettingsV1', () => {
  it('initializes old settings with empty optional rules without changing unconnected options or the version', () => {
    const result = sanitizeSettings({ version: 1, sources: { refreshIntervalMin: 60, boostKeywords: ['paper'] } })
    expect(result.version).toBe(DEFAULT_SETTINGS.version)
    expect(result.reading.categoryExclusions).toEqual({})
    expect(result.sources.mutedSources).toEqual([])
    expect(result.sources.demotedSources).toEqual([])
    expect(result.sources.refreshIntervalMin).toBe(60)
    expect(result.sources.boostKeywords).toContain('paper')
  })

  it('uses existing category names and the custom rule prefix; all cannot be removed from', () => {
    expect(['ai', 'sports', 'tech', 'custom:Morning_scan'].every(isCurationCategoryKey)).toBe(true)
    expect(['all', 'global', 'custom:', 'Custom:global', 'not-a-category'].some(isCurationCategoryKey)).toBe(false)
    expect(sanitizeCategoryExclusions({
      all: ['topic-2'], sports: ['topic-1', 'topic-1', { text: 'topic-2' }],
      'custom:Morning_scan': ['topic-1'], 'custom:': ['topic-9'],
    })).toEqual({ sports: ['topic-1'], 'custom:Morning_scan': ['topic-1'] })
  })

  it('keeps the most recent 300 different topic IDs in each independent bucket', () => {
    const list = Array.from({ length: 302 }, (_, index) => 'topic-' + index)
    const normalized = sanitizeCategoryExclusions({ ai: [...list, list[0]], tech: ['topic-0'] })
    expect(normalized.ai).toHaveLength(MAX_CATEGORY_EXCLUSIONS)
    expect(normalized.ai.at(-1)).toBe('topic-0')
    expect(normalized.ai.slice(0, 2)).toEqual(['topic-3', 'topic-4'])
    expect(normalized.tech).toEqual(['topic-0'])
  })

  it('accepts bounded adapter/feed IDs only; normalizes duplicates without touching legacy ranking', () => {
    const valid = ['adapter:cls', 'feed:r03-123', 'feed:beta-456']
    expect(valid.every(isCurationSourceKey)).toBe(true)
    expect(['other:cls', 'feed:paper edition', 'feed:https://example.org/rss', 'adapter:'].some(isCurationSourceKey)).toBe(false)
    expect(sanitizeCurationSourceKeys([...valid, ' adapter:cls ', 'feed:bad key'])).toEqual([valid[1], valid[2], valid[0]])
    const read = sanitizeSettings(JSON.parse(JSON.stringify({
      sources: { mutedSources: valid, demotedSources: [valid[1]], downweightedSources: ['已有标签'] },
      reading: { categoryExclusions: { tech: ['topic-331'] } },
    })))
    expect(read.sources.mutedSources).toEqual(valid)
    expect(read.sources.demotedSources).toEqual([valid[1]])
    expect(read.sources.downweightedSources).toEqual(['已有标签'])
    expect(read.reading.categoryExclusions).toEqual({ tech: ['topic-331'] })
  })

  it('restores exactly one documented scope; clearing one kind does not erase other settings', () => {
    const original = sanitizeSettings({
      sources: { mutedSources: ['feed:weekend', 'adapter:cls'], demotedSources: ['feed:weekend'], refreshIntervalMin: 60 },
      reading: { categoryExclusions: { ai: ['one', 'two'], tech: ['one'] }, hiddenTopicIds: ['three', 'one'] },
    })
    const one = removePersonalRule(original, { kind: 'by-category', id: 'one', category: 'ai' })
    expect(one.reading.categoryExclusions).toEqual({ ai: ['two'], tech: ['one'] })
    const two = removePersonalRule(one, { kind: 'muted', id: 'feed:weekend' })
    expect(personalRuleRows(two, 'muted')).toEqual([{ kind: 'muted', id: 'adapter:cls' }])
    expect(personalRuleRows(two, 'demoted')).toEqual([{ kind: 'demoted', id: 'feed:weekend' }])
    const three = clearPersonalRuleGroup(two, 'hidden')
    expect(three.reading.hiddenTopicIds).toEqual([])
    expect(three.reading.categoryExclusions).toBe(two.reading.categoryExclusions)
    expect(three.sources).toBe(two.sources)
    expect(three.sources.refreshIntervalMin).toBe(60)
    expect(original.reading.hiddenTopicIds).toEqual(['three', 'one'])
    expect(removePersonalRule(three, { kind: 'hidden', id: 'one' })).toBe(three)
  })

  it('maps the real desktop settings search to a live accordion and preserves all four sets of placeholders', () => {
    const hit = SETTINGS_SEARCH_ENTRIES.find((candidate) => candidate.id === 'sources-personal-curation')
    expect(hit).toMatchObject({ section: 'sources', anchor: 'sources-personal-curation', requires: 'desktop' })
    expect(groupForSourcesAnchor(hit?.anchor)).toBe('platforms')
    for (const set of [en, ja, ko]) {
      expect(Object.keys(set)).toEqual(Object.keys(zh))
      for (const key of Object.keys(zh) as Array<keyof typeof zh>) {
        expect(set[key].match(/\{\w+\}/g)?.sort() ?? []).toEqual(zh[key].match(/\{\w+\}/g)?.sort() ?? [])
      }
    }
  })
})
