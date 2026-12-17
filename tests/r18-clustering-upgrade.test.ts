import { describe, expect, it } from 'vitest'
import {
  computeSalientOverlap,
  extractHeadlineSalientTokens,
  hasContradictoryEventFrame,
  isDigestOrRoundup,
  normalizeEnglishToken,
} from '../electron/backend/clustering-features'

describe('R18 Clustering Upgrade · general deterministic features', () => {
  it('detects daily briefs, morning/evening roundups and multi-item digests', () => {
    expect(isDigestOrRoundup('Morning Brief: Fed holds rates and tech rallies')).toBe(true)
    expect(isDigestOrRoundup('科技早报：芯片出口、自动驾驶与手机新品汇总')).toBe(true)
    expect(isDigestOrRoundup('限免 5 款 iOS 效率应用推荐')).toBe(true)
    expect(isDigestOrRoundup('5 things to know before markets open')).toBe(true)
    expect(isDigestOrRoundup('Daily digest', '1. 第一件事发生了变化 2. 第二件事也发布了公告 3. 第三件事引发关注')).toBe(true)

    expect(isDigestOrRoundup('OpenAI releases new reasoning model for developers')).toBe(false)
    expect(isDigestOrRoundup('央行宣布下调金融机构存款准备金率')).toBe(false)
  })

  it('normalizes common English abbreviations, UK/US spellings and inflections', () => {
    expect(normalizeEnglishToken('POWs')).toBe('prisoner')
    expect(normalizeEnglishToken('prisoners')).toBe('prisoner')
    expect(normalizeEnglishToken('UK')).toBe('british')
    expect(normalizeEnglishToken('Britain')).toBe('british')
    expect(normalizeEnglishToken('Fed')).toBe('federal_reserve')
    expect(normalizeEnglishToken('acquisitions')).toBe('acquire')
    expect(normalizeEnglishToken('optimise')).toBe('optimize')
    expect(normalizeEnglishToken('colour')).toBe('color')
  })

  it('extracts salient proper nouns and quoted titles and computes overlap', () => {
    const a = extractHeadlineSalientTokens('Apple unveils «Vision Pro» update with Federal Reserve data')
    const b = extractHeadlineSalientTokens('Federal Reserve report cites Apple hardware demand')
    const overlap = computeSalientOverlap(a, b)
    expect(overlap.shared).toBeGreaterThanOrEqual(1)
    expect(overlap.overlapCoeff).toBeGreaterThan(0)

    const zhA = extractHeadlineSalientTokens('《黑神话》销量突破新高引发玩家热议')
    const zhB = extractHeadlineSalientTokens('国产游戏《黑神话》海外口碑持续攀升')
    expect(computeSalientOverlap(zhA, zhB).shared).toBeGreaterThanOrEqual(1)
  })

  it('flags mutually exclusive event frames to prevent false merges on shared entities', () => {
    expect(
      hasContradictoryEventFrame(
        'Nvidia stock price target raised by Wall Street analyst rating',
        'Nvidia faces diplomatic sanction talks with ambassador',
      ),
    ).toBe(true)

    expect(
      hasContradictoryEventFrame(
        'Elden Ring review and retrospective impressions',
        'Elden Ring 40% off discount deal on sale this weekend',
      ),
    ).toBe(true)

    expect(
      hasContradictoryEventFrame(
        'OpenAI launches GPT-5 API for enterprise developers',
        'OpenAI officially announces GPT-5 model availability',
      ),
    ).toBe(false)
  })
})
