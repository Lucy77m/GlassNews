import { readFileSync } from 'node:fs'
import { BILINGUAL_ENTITIES } from '../electron/backend/data/bilingual-entities'
import { BILINGUAL_EVENT_VERBS } from '../electron/backend/data/bilingual-event-verbs'
import { CandidateIndex, computeTopicSimilarity } from '../electron/backend/clustering'
import { describe, expect, it } from 'vitest'
import {
  XLINGUAL_LEXICON_SIZE,
  XLINGUAL_VERB_FAMILY_COUNT,
  detectDominantLanguage,
  extractDateAnchors,
  extractEntityKeys,
  extractModels,
  extractVerbFamilies,
  extractNumberAnchors,
  xlingualSimilarity,
} from '../electron/backend/clustering-xlingual'

describe('R24 xlingual: language detection', () => {
  it('detects zh/en/ja/ko', () => {
    expect(detectDominantLanguage('OpenAI 发布 GPT-5 模型')).toBe('zh')
    expect(detectDominantLanguage('OpenAI launches GPT-5 model')).toBe('en')
    expect(detectDominantLanguage('アップルが新製品を発表')).toBe('ja')
    expect(detectDominantLanguage('삼성이 신제품을 발표했다')).toBe('ko')
  })
})

describe('R24 xlingual: static lexicon contract', () => {
  it('loads exactly the reviewed offline snapshots', () => {
    const entities = readFileSync('electron/backend/data/bilingual-entities.json')
    expect(entities.length).toBeLessThanOrEqual(400 * 1024)
    expect(BILINGUAL_ENTITIES).toEqual(JSON.parse(entities.toString()).entities)
    const verbs = readFileSync('electron/backend/data/bilingual-event-verbs.json', 'utf8')
    expect(BILINGUAL_EVENT_VERBS).toEqual(JSON.parse(verbs).families)
    expect(BILINGUAL_ENTITIES.filter(e => e.zh.some(z => /\p{Script=Han}/u.test(z))).length).toBeGreaterThanOrEqual(3000)
  })

  it('lexicon has 3000-5000 entries and event verbs', () => {
    expect(XLINGUAL_LEXICON_SIZE).toBeGreaterThanOrEqual(3000)
    expect(XLINGUAL_LEXICON_SIZE).toBeLessThanOrEqual(5000)
    expect(XLINGUAL_VERB_FAMILY_COUNT).toBeGreaterThanOrEqual(100)
  })
})

describe('R24 xlingual: number + unit normalization', () => {
  it('normalizes 万/亿/million/billion and currencies', () => {
    const zh = extractNumberAnchors('交易规模达65亿美元，同比增长12%')
    const en = extractNumberAnchors('the deal reached $6.5 billion, up 12 percent')
    // 65亿 = 6.5 billion = 6.5e9；共享 amount 锚点（usd 或 num）
    const shared = [...zh].filter((x) => en.has(x))
    expect(shared).toContain('cur:usd:6500000000')
    expect([...zh].some((x) => x.startsWith('pct:12'))).toBe(true)
    expect([...en].some((x) => x.startsWith('pct:12'))).toBe(true)
  })

  it('normalizes £150 vs 150英镑 (BBC licence fee)', () => {
    const zh = extractNumberAnchors('每户每年必须缴150英镑')
    const en = extractNumberAnchors('a £150 licence fee')
    expect([...zh].some((x) => x === 'cur:gbp:150')).toBe(true)
    expect([...en].some((x) => x === 'cur:gbp:150')).toBe(true)
  })
})

describe('R24 xlingual: date and model anchors', () => {
  it('normalizes dates cross-lingually', () => {
    expect([...extractDateAnchors('12月17日发布')]).toContain('md:12-17')
    expect([...extractDateAnchors('released on December 17')]).toContain('md:12-17')
  })

  it('recognizes hyphenated counts and overlapping event verbs', () => {
    expect(extractNumberAnchors('22-core chip')).toContain('cnt:core:22')
    expect(extractNumberAnchors('22 核芯片')).toContain('cnt:core:22')
    expect(extractVerbFamilies('release')).toContain('launch')
    expect(extractVerbFamilies('发布')).toContain('launch')
  })

  it('extracts product models', () => {
    expect([...extractModels('iPhone 18 and Samsung Galaxy S27')]).toEqual(
      expect.arrayContaining(['iphone-18', 'galaxy-s27']),
    )
  })
})

describe('R24 xlingual: cross-lingual similarity', () => {
  it('returns null for same-language pairs (zh-zh, en-en)', () => {
    expect(xlingualSimilarity({ title: '苹果发布新手机' }, { title: '苹果推出新款平板' })).toBeNull()
    expect(xlingualSimilarity({ title: 'Apple launches new phone' }, { title: 'Apple unveils new tablet' })).toBeNull()
  })

  it('scores a genuine same-event en-zh pair above threshold (EA / Savvy Games)', () => {
    const score = xlingualSimilarity(
      { title: 'Electronic Arts to Merge With Savvy Games In Saudi-Backed Deal' },
      { title: '整合 EA 与 Savvy Games，沙特主权财富基金 PIF 宣布成立 Savvy Entertainment' },
    )
    expect(score).not.toBeNull()
    expect(score!).toBeGreaterThanOrEqual(0.24)
  })

  it('scores BBC licence fee pair above threshold via shared £150 amount', () => {
    const score = xlingualSimilarity(
      { title: "What does the £150 'household fee' mean for the BBC?" },
      { title: '每户每年必须缴150英镑养BBC，英国电视人头税引发政治风暴' },
    )
    expect(score!).toBeGreaterThanOrEqual(0.24)
  })

  it('hard-vetoes conflicting product models', () => {
    expect(extractModels('iPhone 18 dummy leaks')).toContain('iphone-18')
    const score = xlingualSimilarity(
      { title: 'Alleged iPhone 18 Dummy Ditches the Camera Bump' },
      { title: 'iPhone 6s Plus/XS Max两款手机被苹果列入停产产品' },
    )
    expect(score).toBe(0)
  })

  it('hard-vetoes conflicting years (same person, different time)', () => {
    const score = xlingualSimilarity(
      { title: "Lionel Messi's 2026 World Cup final falls short" },
      { title: '2022年阿根廷世界杯夺冠四周年回顾' },
    )
    expect(score).toBe(0)
  })

  it('keeps same-entity different-event pairs below threshold (GPT-6.3 two demos)', () => {
    const score = xlingualSimilarity(
      { title: "OpenAI's GPT-6.3 Astra guesses iPhone PINs from videos of thumb movements" },
      { title: 'GPT-6.3 Astra能连续工作24小时：OpenAI开始把AI变成真正的员工' },
    )
    expect(score!).toBeLessThan(0.24)
  })

  it('keeps unrelated en-zh pairs at zero', () => {
    const score = xlingualSimilarity(
      { title: 'Local officials open a new library in the northern town' },
      { title: '台风蔷琵逼近东海，沿海将有8-9级大风' },
    )
    expect(score).toBe(0)
  })
})

describe('R24 xlingual: entity lexicon matching', () => {
  it('maps notable entities across languages', () => {
    const en = extractEntityKeys('Nvidia CEO Jensen Huang testified before Congress')
    const zh = extractEntityKeys('英伟达CEO黄仁勋在国会作证')
    // 至少应有英伟达/nvidia 类的共享实体映射（词典命中）
    expect([...en].filter(key => zh.has(key))).toContain('proj:nvidia')
  })
})

describe('R24 production matching', () => {
  const now = '2026-01-01T12:00:00Z'
  const source = (title: string) => ({ title, excerpt: '', publishedAt: now })
  const candidate = (headline: string) => ({ id: 'topic', headline, neutralSummary: '', updatedAt: now })

  it('retrieves a translated entity without a common word', () => {
    const index = new CandidateIndex([candidate('英伟达宣布收购新创企业')])
    expect(index.match(source('Nvidia announces acquisition of startup'))?.id).toBe('topic')
  })

  it.each([
    ['Nvidia RTX 5090 sales increase 10%', '英伟达 Nvidia RTX 5090 销量增长 20％'],
    ['Nvidia RTX 5090 launch 2026', '英伟达 Nvidia RTX 5090 发布于2025年'],
    ['Nvidia releases RTX 5090', '英伟达 Nvidia 发布 RTX 5080'],
  ])('vetoes conflicts even with common lexical evidence: %s', (en, zh) => {
    expect(computeTopicSimilarity(source(en), candidate(zh))).toBe(0)
    expect(computeTopicSimilarity(source(zh), candidate(en))).toBe(0)
  })
})
