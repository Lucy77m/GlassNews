import { describe, expect, it } from 'vitest'
import {
  CandidateIndex,
  canonicalizeReferenceUrl,
  categoryToDomainTheme,
  clustering,
  compareLanguages,
  computeClusterHeat,
  computeTopicSimilarity,
  extractEntityKeys,
  extractEventNumbers,
  extractVerbFamilies,
  inferTopicCategory,
  isXlingualLexiconConfigured,
  XLINGUAL_LEXICON_SIZE,
  XLINGUAL_VERB_FAMILY_COUNT,
} from '../src/core/clustering'

// This file must not import electron/backend/clustering*: the core module graph stays
// unconfigured, matching the mobile bundle where the desktop lexicon is never injected.
describe('R26 shared clustering core (unconfigured xlingual)', () => {
  it('keeps the cross-language engine inert until the desktop lexicon is injected', () => {
    expect(isXlingualLexiconConfigured()).toBe(false)
    expect(clustering.xlingual).toBe(false)
    expect(XLINGUAL_LEXICON_SIZE).toBe(0)
    expect(XLINGUAL_VERB_FAMILY_COUNT).toBe(0)
    expect(compareLanguages(
      { title: 'OpenAI launches GPT-5 model' },
      { title: 'OpenAI 发布 GPT-5 模型' },
    )).toBeNull()
    expect(extractEntityKeys('英伟达CEO黄仁勋在国会作证').size).toBe(0)
    expect(extractVerbFamilies('OpenAI launches GPT-5 model').size).toBe(0)
  })

  it('keeps same-language matching, category and heat behavior intact', () => {
    const publishedAt = '2026-12-18T10:00:00.000Z'
    const source = {
      title: 'Nvidia unveils Blackwell GPU architecture for data centers',
      excerpt: 'The new architecture targets large-scale AI inference workloads.',
      publishedAt,
      url: 'https://example.test/news/nvidia-blackwell?utm_source=feed',
      publisher: 'Example',
    }
    const candidate = {
      headline: 'Nvidia unveils Blackwell GPU architecture for data centers',
      neutralSummary: 'The new architecture targets large-scale AI inference workloads.',
      updatedAt: publishedAt,
      sourceUrls: ['https://www.example.test/news/nvidia-blackwell'],
    }
    expect(computeTopicSimilarity(source, candidate, { windowMs: 48 * 3_600_000 })).toBe(0.85)
    expect(canonicalizeReferenceUrl('https://www.Example.test/a/?utm_source=x&b=1#top')).toBe('example.test/a?b=1')
    expect(extractEventNumbers('GPT-5 launch draws 1.5 magnitude coverage').has('model:gpt-5')).toBe(true)

    const index = new CandidateIndex([{ id: 'topic-1', ...candidate }])
    expect(index.match(source)).toEqual({ id: 'topic-1', score: 0.95 })
    expect(index.match({ ...source, publishedAt: '2026-12-25T10:00:00.000Z' })).toBeNull()

    expect(inferTopicCategory('OpenAI releases new GPT-5 model for developers', 'hot')).toBe('ai')
    expect(inferTopicCategory('Nvidia launches new Blackwell GPU chip', 'hot')).toBe('tech')
    expect(categoryToDomainTheme('finance')).toBe('finance')
    const heat = computeClusterHeat([{
      id: 's1', url: 'https://example.test/a', platform: 'weibo', region: 'cn', title: 't', excerpt: '',
      publishedAt: '2026-12-18T09:00:00.000Z', capturedAt: publishedAt, sentiment: 'neutral',
      sourceRank: 1, sourceLabel: '微博', engagementScore: 100,
    } as never], Date.parse(publishedAt))
    expect(heat).toBeGreaterThanOrEqual(10)
    expect(heat).toBeLessThanOrEqual(100)
  })
})
