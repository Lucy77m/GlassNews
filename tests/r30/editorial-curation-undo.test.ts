import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceItem } from '@/contracts/glassnews'
import { buildEditorialCurationTarget } from '@/lib/editorial-curation-subject'
import { applyEditorialCurationRule, EDITORIAL_UNDO_MS, getEditorialRuleState } from '@/lib/editorial-curation'
import { dismissToast, getToast } from '@/lib/toast-store'
import { cloneDefaultSettings } from '@/settings/constants'
import { flushSettings, getSettingsSnapshot, updateSessionMemory, updateSettings } from '@/settings/store'

const snapshot = () => getSettingsSnapshot().settings
const at = (category: string) => snapshot().reading.categoryExclusions?.[category] ?? []
const remove = (topicId: string) => ({ kind: 'exclude' as const, category: 'tech', topicId })
const mute = (sourceKey: string) => ({ kind: 'mute' as const, sourceKey })

beforeEach(() => {
  vi.useFakeTimers()
  updateSettings(() => cloneDefaultSettings())
  dismissToast()
})
afterEach(async () => {
  await flushSettings()
  vi.clearAllTimers()
  vi.useRealTimers()
  dismissToast()
})

describe('5 second editorial delta undo', () => {
  it('reverses a rule from the latest settings, preserving another rule and session edits', () => {
    expect(applyEditorialCurationRule(mute('adapter:hn'))).toBe(true)
    const toast = getToast()
    expect(toast).toMatchObject({ durationMs: EDITORIAL_UNDO_MS, presentation: 'paper' })
    expect(snapshot().sources.mutedSources).toEqual(['adapter:hn'])
    updateSessionMemory({ lastView: 'channels' })
    updateSettings((prev) => ({
      ...prev,
      sources: { ...prev.sources, mutedSources: [...(prev.sources.mutedSources ?? []), 'adapter:reddit'] },
      reading: { ...prev.reading, recordHistory: false },
    }))
    toast?.onAction?.()
    expect(snapshot().sources.mutedSources).toEqual(['adapter:reddit'])
    expect(snapshot().reading.recordHistory).toBe(false)
    expect(snapshot().sessionMemory.lastView).toBe('channels')
  })

  it('accepts 4999ms but does not modify settings at exactly 5000ms', () => {
    let clock = 400
    const now = () => clock
    expect(applyEditorialCurationRule(remove('early'), now)).toBe(true)
    const early = getToast()?.onAction
    clock += EDITORIAL_UNDO_MS - 1
    early?.()
    expect(at('tech')).toEqual([])
    expect(applyEditorialCurationRule(remove('late'), now)).toBe(true)
    const late = getToast()?.onAction
    clock += EDITORIAL_UNDO_MS
    late?.()
    expect(at('tech')).toEqual(['late'])
  })

  it('never clears a same-key rule that the user removed and manually put back', () => {
    expect(applyEditorialCurationRule(mute('feed:exact-1'))).toBe(true)
    const stale = getToast()?.onAction
    updateSettings((prev) => ({ ...prev, sources: { ...prev.sources, mutedSources: [] } }))
    updateSettings((prev) => ({ ...prev, sources: { ...prev.sources, mutedSources: ['feed:exact-1'] } }))
    stale?.()
    expect(snapshot().sources.mutedSources).toEqual(['feed:exact-1'])
  })

  it('restores only this category entry and its displaced oldest item, not a newer eviction', () => {
    const original = Array.from({ length: 300 }, (_, index) => 'original-' + index)
    updateSettings((prev) => ({
      ...prev, reading: { ...prev.reading, categoryExclusions: { tech: original, hot: ['unrelated'] } },
    }))
    expect(applyEditorialCurationRule(remove('first'))).toBe(true)
    const first = getToast()?.onAction
    expect(at('tech')).toEqual([...original.slice(1), 'first'])
    expect(applyEditorialCurationRule(remove('second'))).toBe(true)
    expect(at('tech')).toEqual([...original.slice(2), 'first', 'second'])
    first?.()
    expect(at('tech')).toEqual([original[0], ...original.slice(2), 'second'])
    expect(at('hot')).toEqual(['unrelated'])
  })

  it('does not revive an older item after the category is explicitly cleared', () => {
    const original = Array.from({ length: 300 }, (_, index) => 'original-' + index)
    updateSettings((prev) => ({
      ...prev, reading: { ...prev.reading, categoryExclusions: { tech: original } },
    }))
    expect(applyEditorialCurationRule(remove('latest'))).toBe(true)
    const stale = getToast()?.onAction
    updateSettings((prev) => ({
      ...prev, reading: { ...prev.reading, categoryExclusions: { tech: ['different-pinned'] } },
    }))
    stale?.()
    expect(at('tech')).toEqual(['different-pinned'])
  })

  it('does not write all-category, unknown identifiers, duplicates or contradictory boost keys', () => {
    expect(applyEditorialCurationRule({ ...remove('no'), category: 'all' })).toBe(false)
    expect(applyEditorialCurationRule(mute('rss:inferred-label'))).toBe(false)
    expect(applyEditorialCurationRule({ kind: 'block', keyword: 'GlassNews' })).toBe(true)
    const previous = getToast()
    expect(applyEditorialCurationRule({ kind: 'block', keyword: ' glassNEWS ' })).toBe(false)
    expect(getEditorialRuleState(snapshot(), { kind: 'boost', keyword: 'GlassNews' })).toBe('blocked')
    expect(applyEditorialCurationRule({ kind: 'boost', keyword: 'GlassNews' })).toBe(false)
    expect(getToast()).toBe(previous)
    expect(snapshot().sources.mutedKeywords).toEqual(['GlassNews'])
    expect(snapshot().sources.boostKeywords).toEqual([])
  })

  it('restores an actual source eviction at the source-rule capacity', () => {
    const original = Array.from({ length: 2_048 }, (_, index) => 'feed:f' + index)
    updateSettings((prev) => ({ ...prev, sources: { ...prev.sources, mutedSources: original } }))
    expect(applyEditorialCurationRule(mute('feed:extra'))).toBe(true)
    expect(snapshot().sources.mutedSources).toEqual([...original.slice(1), 'feed:extra'])
    getToast()?.onAction?.()
    expect(snapshot().sources.mutedSources).toEqual(original)
  })

  it('preserves a manually renamed keyword even when it folds to the same rule', () => {
    expect(applyEditorialCurationRule({ kind: 'block', keyword: 'GlassNews' })).toBe(true)
    const stale = getToast()?.onAction
    updateSettings((prev) => ({ ...prev, sources: { ...prev.sources, mutedKeywords: ['GLASSNEWS'] } }))
    stale?.()
    expect(snapshot().sources.mutedKeywords).toEqual(['GLASSNEWS'])
  })

  it('does not discard old keywords to add a new one to a full legacy keyword list', () => {
    const keywords = Array.from({ length: 100 }, (_, index) => 'keyword-' + index)
    updateSettings((prev) => ({ ...prev, sources: { ...prev.sources, boostKeywords: keywords } }))
    expect(getEditorialRuleState(snapshot(), { kind: 'boost', keyword: 'new keyword' })).toBe('full')
    expect(applyEditorialCurationRule({ kind: 'boost', keyword: 'new keyword' })).toBe(false)
    expect(snapshot().sources.boostKeywords).toEqual(keywords)
  })
})

describe('editorial source choice describes exact memberships', () => {
  const article: SourceItem = {
    id: 'row-fixture', platform: 'rss', region: 'en', sourceLabel: 'Same source label',
    title: 'NVIDIA CUDA, OpenAI GPT and Google Gemini', excerpt: '',
    url: 'https://example.org/article', publishedAt: '2026-12-20T00:00:00Z', engagementScore: 5, sentiment: 'neutral',
    curationSourceKeys: ['feed:exact-1', 'feed:exact-2'],
  }
  const names = new Map([['feed:exact-1', 'Same title'], ['feed:exact-2', 'Same title']])
  it('shows both exact feeds in a generic row, but the current feed only in a selected channel', () => {
    const general = buildEditorialCurationTarget({ names, category: 'tech', visibleTopics: new Set(['t1']) },
      article.title, [article], 't1')
    expect(general?.exclude).toEqual({ category: 'tech', topicId: 't1' })
    expect(general?.sources).toEqual([
      { key: 'feed:exact-1', label: 'Same title' }, { key: 'feed:exact-2', label: 'Same title' },
    ])
    expect(general?.keywords.length).toBeGreaterThan(0)
    const selected = buildEditorialCurationTarget({ names, channelSource: 'feed:exact-2' }, article.title, [article])
    expect(selected?.sources).toEqual([{ key: 'feed:exact-2', label: 'Same title' }])
  })

  it('does not infer an RSS key from a label or omit real words when the current category is all', () => {
    const missing = { ...article, curationSourceKeys: undefined }
    const subject = buildEditorialCurationTarget({ names, category: 'all', visibleTopics: new Set(['t1']) },
      missing.title, [missing], 't1')
    expect(subject?.sources).toEqual([])
    expect(subject?.exclude).toBeUndefined()
    expect(subject?.keywords.every((keyword) => missing.title.includes(keyword))).toBe(true)
  })
})
