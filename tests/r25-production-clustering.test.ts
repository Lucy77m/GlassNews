import { describe, expect, it } from 'vitest'
import { CandidateIndex, computeTopicSimilarity } from '../electron/backend/clustering'
import { compareLanguages } from '../electron/backend/clustering-xlingual'

const publishedAt = '2026-04-08T09:00:00Z'

describe('R25 production retains the R24 matching contract', () => {
  it('retrieves the same acquisition using a bilingual entity and equivalent monetary units', () => {
    const source = {
      title: 'Nvidia acquires a robotics startup for $4 billion',
      excerpt: '',
      publishedAt,
    }
    const candidate = {
      id: 'acquisition',
      headline: '英伟达以40亿美元收购机器人初创企业',
      neutralSummary: '',
      updatedAt: publishedAt,
    }
    expect(computeTopicSimilarity(source, candidate)).toBeGreaterThanOrEqual(0.24)
    expect(new CandidateIndex([candidate]).match(source)?.id).toBe(candidate.id)
  })

  it('vetoes a different amount for the same participants rather than merging by alias', () => {
    const source = {
      title: 'Nvidia acquires a robotics startup for $4 billion',
      excerpt: '',
      publishedAt,
    }
    const candidate = {
      id: 'different',
      headline: '英伟达以20亿美元收购机器人初创企业',
      neutralSummary: '',
      updatedAt: publishedAt,
    }
    expect(computeTopicSimilarity(source, candidate)).toBe(0)
    expect(new CandidateIndex([candidate]).match(source)).toBeNull()
  })

  it('preserves URL identity without the experimental cross-language ranking', () => {
    const url = 'https://example.com/info/article'
    const source = { title: 'A short market update', excerpt: '', publishedAt, url }
    const candidate = {
      id: 'same-publication',
      headline: '交易市场更新简报',
      neutralSummary: '',
      updatedAt: publishedAt,
      sourceUrls: [url],
    }
    expect(computeTopicSimilarity(source, candidate)).toBe(0.85)
    expect(new CandidateIndex([candidate]).match(source)).toEqual({ id: candidate.id, score: 0.95 })
  })

  it('does not route two headlines in the same language to the bilingual scorer', () => {
    expect(compareLanguages({ title: 'Software delivery is delayed' }, { title: 'Software shipping has begun' })).toBeNull()
    expect(compareLanguages({ title: '软件交付推迟' }, { title: '软件已开始交付' })).toBeNull()
  })
})
