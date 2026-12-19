import { describe, expect, it } from 'vitest'
import { CandidateIndex, compareLanguages, computeTopicSimilarity, extractEntityKeys } from '../electron/backend/clustering'
import { normalizeEnglishToken } from '../electron/backend/clustering-features'

const NOW = '2026-12-15T12:00:00.000Z'
const source = (title: string, excerpt = '', url?: string) => ({ title, excerpt, publishedAt: NOW, ...(url ? { url } : {}) })
const candidate = (id: string, headline: string, summary = '', updatedAt = NOW) => ({ id, headline, neutralSummary: summary, updatedAt })

describe('R26 W5 · Zero-AI clustering tuning contracts', () => {
  it('normalizes general English irregular verbs, news stems and abbreviations without homograph damage', () => {
    expect(normalizeEnglishToken('wrote')).toBe('write')
    expect(normalizeEnglishToken('bought')).toBe('buy')
    expect(normalizeEnglishToken('won')).toBe('win')
    expect(normalizeEnglishToken('organizations')).toBe('organ')
    expect(normalizeEnglishToken('optimise')).toBe('optimize')
    expect(normalizeEnglishToken('left')).toBe('left')
    expect(normalizeEnglishToken('saw')).toBe('saw')
    expect(normalizeEnglishToken('found')).toBe('found')
  })

  it('drops ambiguous short aliases from the injected lexicon while keeping unambiguous entities', () => {
    // 「时尚」同时属于两本杂志/品牌词条，属于歧义短别名，不能误配到任一实体。
    expect(extractEntityKeys('时尚').size).toBe(0)
    expect([...extractEntityKeys('苹果发布新款设备')]).toContain('proj:apple')
  })

  it('tightens cross-lingual single generic entity matches below threshold', () => {
    const xl = compareLanguages(
      { title: 'Apple launches a new tablet for students' },
      { title: '苹果发布面向学生的新款平板' },
    )
    expect(xl === 'conflict' ? 0 : (xl ?? 0)).toBeLessThan(0.24)
  })

  it('aligns CandidateIndex IDF weights with pairwise staticNewsTermWeight calibration', () => {
    const a = 'Gas Pipe for Oracle-OpenAI New Mexico Data Center Wins Approval'
    const b = '美国星际之门迎关键突破！OpenAI 1650亿美元数据中心获天然气管道批准'
    const pairwise = computeTopicSimilarity(source(a), candidate('zh', b, b), { windowMs: 48 * 3_600_000 })
    expect(pairwise).toBeGreaterThan(0.18)
    expect(pairwise).toBeLessThan(0.24)
    const index = new CandidateIndex([candidate('zh', b, b)])
    expect(index.match(source(a), 0.24)).toBeNull()
    const scored = index.match(source(a), 0.1)
    expect(scored?.id).toBe('zh')
    expect(Math.abs((scored?.score ?? 0) - pairwise)).toBeLessThan(0.03)
  })

  it('exposes gray-zone candidates only inside [0.14, 0.36) and keeps exact URL matches at 0.95', () => {
    const a = 'Gas Pipe for Oracle-OpenAI New Mexico Data Center Wins Approval'
    const b = '美国星际之门迎关键突破！OpenAI 1650亿美元数据中心获天然气管道批准'
    const index = new CandidateIndex([
      candidate('zh', b, b),
      candidate('strong', 'OpenAI data center gas pipeline approval wins in New Mexico', 'OpenAI gas pipe approval wins'),
    ])
    const gray = index.findGrayZoneCandidates(source(a, '', 'https://example.org/a'), {
      low: 0.14,
      high: 0.36,
      threshold: 0.24,
      excludeIds: new Set(['strong']),
    })
    expect(gray.map((item) => item.id)).toContain('zh')
    for (const item of gray) {
      expect(item.lexicalScore).toBeGreaterThanOrEqual(0.14)
      expect(item.lexicalScore).toBeLessThan(0.36)
    }
    expect(gray.map((item) => item.id)).not.toContain('strong')
    expect(index.match(source('Any title', '', 'https://example.org/zh-shared-url'), 0.24)).toBeNull()
    const urlIndex = new CandidateIndex([{ ...candidate('url-topic', '不同标题'), sourceUrls: ['https://example.org/shared'] }])
    expect(urlIndex.match(source('另一个标题', '', 'https://example.org/shared'), 0.24)).toEqual({ id: 'url-topic', score: 0.95 })
  })

  it('retrieves a rare-signal candidate beyond common posting noise via the Top-32 rare pool', () => {
    const noise = Array.from({ length: 40 }, (_, i) =>
      candidate(`noise-${i}`, `Chip semiconductor quarterly earnings report batch-${i}`, 'chip industry results'),
    )
    const target = candidate('rare-target', 'Zirconium photonics breakthrough accelerates optical chips', 'zirconium photonics')
    const index = new CandidateIndex([...noise, target])
    const hit = index.match(source('Zirconium photonics breakthrough optical chips'), 0.24)
    expect(hit?.id).toBe('rare-target')
  })

  it('breaks equal-score runtime matches deterministically by topic id', () => {
    const headline = 'OpenAI unveils new artificial intelligence model for developers'
    const index = new CandidateIndex([candidate('b-topic', headline), candidate('a-topic', headline)])
    expect(index.match(source(headline), 0.24)?.id).toBe('a-topic')
  })

  it('guards a low-cohesion multi-source cluster against weak single-member bridging', () => {
    const bridge = {
      id: 'bridge',
      headline: 'Apple launches new iPhone with brighter display',
      neutralSummary: 'Apple iPhone display upgrade',
      updatedAt: NOW,
      representatives: [
        { title: 'Apple launches new iPhone with brighter display', excerpt: 'Apple iPhone display upgrade', publishedAt: NOW, url: 'https://example.org/a' },
        { title: 'Tesla recalls electric vehicles over battery fire risk', excerpt: 'Tesla EV battery fire recall', publishedAt: NOW, url: 'https://example.org/b' },
      ],
    }
    const index = new CandidateIndex([bridge])
    expect(index.match(source('Apple updates supplier contracts for display panels'), 0.24)).toBeNull()
  })
})
