import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CandidateIndex, computeTopicSimilarity } from '../electron/backend/clustering'
import { compareLanguages, extractEntityKeys, extractNumberAnchors, extractVerbFamilies, xlingualSimilarity } from '../electron/backend/clustering-xlingual'

const now = '2026-06-01T08:00:00Z'
const similarity = (a: { title: string; excerpt?: string }, b: { title: string; excerpt?: string }) =>
  computeTopicSimilarity(
    { title: a.title, excerpt: a.excerpt ?? '', publishedAt: now },
    { headline: b.title, neutralSummary: b.excerpt ?? '', updatedAt: now },
  )

describe('R25 headline evidence and cautious lead corroboration', () => {
  it.each([
    ['Japan warns of a ¥25 billion budget revision', '日本财政部门警告新增300亿日元拨款缺口'],
    ['Acme partners on 2024 climate study', 'Acme 参与2025年气候调查'],
    ['Nvidia launches RTX 5090', '英伟达发布 RTX 5080 新显卡'],
    ['Bank of England rate cut takes effect 2 June', '英国央行减息6月3日正式生效'],
  ])('still vetoes title-level contradictions: %s / %s', (en, zh) => {
    expect(compareLanguages({ title: en }, { title: zh })).toBe('conflict')
    expect(compareLanguages({ title: zh }, { title: en })).toBe('conflict')
  })

  it('penalizes conflicting background years and amounts without vetoing the headline match', () => {
    const en = { title: 'Nvidia acquires Helio Robotics for $3 billion' }
    const zh = { title: '英伟达以30亿美元收购 Helio Robotics' }
    const withLead = [
      { ...en, excerpt: 'The robotics market grew to $7 billion in 2024.' },
      { ...zh, excerpt: '早在2021年，该行业规模为50亿美元。' },
    ] as const
    const clean = xlingualSimilarity(en, zh)!
    const noisy = xlingualSimilarity(...withLead)!
    expect(clean).toBeGreaterThanOrEqual(0.24)
    expect(noisy).toBeGreaterThanOrEqual(0.24)
    expect(noisy).toBeLessThan(clean)
  })

  it('requires title-level evidence even if the same large company and legal event recur in both leads', () => {
    const en = { title: 'Microsoft opens a new research center', excerpt: 'Microsoft settled a $2 billion lawsuit in 2025.' }
    const zh = { title: '微软 Microsoft 新建云算力设施', excerpt: '微软2025年以20亿美元就诉讼达成和解。' }
    expect(compareLanguages(en, zh)).toBe('unanchored')
    expect(similarity(en, zh)).toBe(0)
    expect(similarity(zh, en)).toBe(0)
  })

  it('does not treat a shared model as an action', () => {
    const en = { title: 'Samsung Galaxy S27 reviews examine the screen' }
    const zh = { title: '三星 Samsung Galaxy S27 用户追踪电池老化' }
    expect(xlingualSimilarity(en, zh)).toBeLessThan(0.24)
  })

  it('accepts concrete action or independently shared object alongside a macro entity', () => {
    expect(xlingualSimilarity(
      { title: 'Australia central bank cuts rates' }, { title: '澳大利亚央行宣布降息' },
    )).toBeGreaterThanOrEqual(0.24)
    expect(xlingualSimilarity(
      { title: 'Nvidia and Xenonix debut prototype' }, { title: '英伟达携 Xenonix 发布原型' },
    )).toBeGreaterThanOrEqual(0.24)
  })

  it('keeps headline signal when both leads add different entities', () => {
    const score = xlingualSimilarity(
      { title: 'Xenonix signs supply agreement with Aerolith', excerpt: 'Nvidia, Microsoft, Tesla, Amazon and Intel are other technology firms.' },
      { title: 'Xenonix 与 Aerolith 签订供应协议', excerpt: '报道也概述了任天堂、丰田、索尼、台积电、宝马、比亚迪的季度情况。' },
    )
    expect(score).toBeGreaterThanOrEqual(0.24)
  })

  it('returns null in both same-language paths even with title conflicts', () => {
    expect(compareLanguages({ title: '欧洲央行宣布降息' }, { title: '欧洲央行决定加息' })).toBeNull()
    expect(compareLanguages({ title: 'Pixel 12 reviews' }, { title: 'Pixel 13 announced' })).toBeNull()
  })
})

describe('R25 numeric and offline dictionary coverage', () => {
  it.each([
    ['投资规模1.25万亿美元', '$1.25 trillion', 'cur:usd:1250000000000'],
    ['金额2兆日圓', '2 trillion yen', 'cur:jpy:2000000000000'],
    ['出货3百万台', 'output was 3 million', 'num:3000000'],
    ['人民币支出5百万元', '5 million yuan', 'cur:cny:5000000'],
  ])('normalizes %s and %s (%s)', (zh, en, want) => {
    // Explicit currency and count amounts must not be copied into an untyped anchor.
    if (zh.includes('出货')) {
      expect(extractNumberAnchors(zh)).toContain('cnt:unit:3000000')
      expect(extractNumberAnchors(en)).toContain(want)
      expect(extractNumberAnchors(zh)).not.toContain(want)
      return
    }
    expect(extractNumberAnchors(zh)).toContain(want)
    expect(extractNumberAnchors(en)).toContain(want)
  })

  it('distinguishes ¥ in Japanese and Chinese price contexts and leaves an ambiguous sign untyped', () => {
    expect(extractNumberAnchors('日本新品售价￥4500')).toContain('cur:jpy:4500')
    expect(extractNumberAnchors('新品售价¥4500')).toContain('cur:cny:4500')
    expect(extractNumberAnchors('¥4500')).not.toContain('cur:jpy:4500')
    expect(extractNumberAnchors('¥4500')).not.toContain('cur:cny:4500')
    expect(extractNumberAnchors('美国设备售价 $2026 million')).toContain('cur:usd:2026000000')
  })

  it('loads shared variants of traditional names and action phrases without fetching data', () => {
    const en = extractEntityKeys('The Bank of England issues a warning')
    const zh = extractEntityKeys('英格蘭銀行發出預警')
    expect([...en].filter(id => zh.has(id))).not.toHaveLength(0)
    expect(extractVerbFamilies('warning issued')).toContain('meteorology-warning')
    expect(extractVerbFamilies('發出預警')).toContain('meteorology-warning')
    const paths = ['bilingual-entities', 'bilingual-event-verbs']
    expect(paths.reduce((bytes, p) => bytes + readFileSync('electron/backend/data/' + p + '.json').length, 0))
      .toBeLessThanOrEqual(500 * 1024)
  })
})

it('R25 retrieves an unknown Latin model through a separate opposite-language index even when the base word is too frequent', () => {
  const distractors = Array.from({ length: 130 }, (_, idx) => ({
    id: 'single-lang-' + idx,
    headline: 'NyxQ41 discussion about the venue ' + idx,
    neutralSummary: '',
    updatedAt: now,
  }))
  const zh = { id: 'target', headline: '晶舟科技 NyxQ41 宣布收购初创企业', neutralSummary: '', updatedAt: now }
  const index = new CandidateIndex([...distractors, zh])
  const source = { title: 'NyxQ41 acquires a fledgling company', excerpt: '', publishedAt: now }
  expect(index.match(source)?.id).toBe('target')
})

it('R25 treats typed event scale and stage as headline evidence, not untyped digits', () => {
  expect(extractNumberAnchors('A magnitude 6.9 quake struck nearby')).toContain('cnt:magnitude:6.9')
  expect(extractNumberAnchors('当地发生6.9级地震')).toContain('cnt:magnitude:6.9')
  expect(compareLanguages(
    { title: 'Earthquake of magnitude 6.9 strikes offshore' }, { title: '沿海发生7.4级地震' },
  )).toBe('conflict')
  expect(extractNumberAnchors('The Cup final ends 4–1')).toContain('cnt:scoreline:1-4')
  expect(extractNumberAnchors('世界杯决赛比分1比4')).toContain('cnt:scoreline:1-4')
  expect(extractNumberAnchors('Third quarter 2026 results')).toContain('cnt:qtr:3')
  expect(extractNumberAnchors('二零二六年第三季度业绩')).toContain('cnt:qtr:3')
  expect(compareLanguages(
    { title: 'Industry award finalists announced' }, { title: '行业奖项公布获奖名单' },
  )).toBe('conflict')
})

it('R25 preserves headline-to-lead corroboration but not a coincidence confined to both leads', () => {
  const a = { title: 'Ferroline defers its plant acquisition until 14 June', excerpt: 'The filing outlines the revised schedule.' }
  const b = { title: 'Ferroline 公布工厂交易安排', excerpt: '收购延至6月14日。' }
  expect(xlingualSimilarity(a, b)).toBeGreaterThanOrEqual(0.24)
  expect(xlingualSimilarity(
    { title: 'Ferroline opens a visitor center', excerpt: 'They reviewed a deal on 14 June.' },
    { title: 'Ferroline 计划扩大销售网络', excerpt: '公司6月14日曾宣布收购。' },
  )).toBeLessThan(0.24)
})
