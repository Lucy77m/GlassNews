import { describe, expect, it } from 'vitest'
import { buildReportDifference, diffRevisionPair, parseDifferenceId, type RevisionInput } from '../electron/backend/report-diff'

function revision(overrides: Partial<RevisionInput>): RevisionInput {
  return {
    id: 1, topicId: 'topic-1', sourceId: 'src-a', label: '来源 A',
    observedAt: '2026-12-17T01:00:00.000Z', title: '标题', excerpt: '导语',
    url: 'https://example.com/a', publishedAt: '2026-12-17T00:00:00.000Z', timeBasis: 'source-published',
    ...overrides,
  }
}

describe('R17 report diff engine', () => {
  it('detects a numeric change when object context and unit match', () => {
    const before = revision({ title: '英伟达第三季度营收 570 亿美元', excerpt: '同比增长明显' })
    const after = revision({ id: 2, title: '英伟达第三季度营收 620 亿美元', excerpt: '同比增长明显' })
    const diffs = diffRevisionPair(before, after)
    expect(diffs).toHaveLength(1)
    expect(diffs[0]).toMatchObject({ kind: 'number', key: 'qty:USD', beforeValue: '57000000000 USD', afterValue: '62000000000 USD' })
  })

  it('ignores identical values, punctuation and marketing wording changes', () => {
    const before = revision({ title: '某公司发布新模型，参数量 70 亿', excerpt: '性能提升' })
    const after = revision({ id: 2, title: '某公司正式发布新模型！参数量70亿', excerpt: '性能提升！' })
    expect(diffRevisionPair(before, after)).toEqual([])
  })

  it('refuses to compare different models and different years', () => {
    const modelsBefore = revision({ title: 'iPhone 17 售价 5999 元', excerpt: '国行价格公布' })
    const modelsAfter = revision({ id: 2, title: 'iPhone 18 售价 6999 元', excerpt: '国行价格公布' })
    expect(diffRevisionPair(modelsBefore, modelsAfter)).toEqual([])
    const yearBefore = revision({ title: '公司 2026 年营收 500 亿元', excerpt: '年报显示' })
    const yearAfter = revision({ id: 2, title: '公司 2027 年营收 560 亿元', excerpt: '年报显示' })
    expect(diffRevisionPair(yearBefore, yearAfter)).toEqual([])
  })

  it('does not compare different units or ambiguous multiple numbers', () => {
    const unitBefore = revision({ title: '某基金规模 500 亿元', excerpt: '公告' })
    const unitAfter = revision({ id: 2, title: '某基金规模 500 亿美元', excerpt: '公告' })
    expect(diffRevisionPair(unitBefore, unitAfter)).toEqual([])
    const multiBefore = revision({ title: '销量 20 万台，增长 15%', excerpt: '数据' })
    const multiAfter = revision({ id: 2, title: '销量 30 万台，增长 12%', excerpt: '数据' })
    const kinds = diffRevisionPair(multiBefore, multiAfter).map((item) => item.key)
    expect(kinds).toEqual(['qty:units', 'qty:percent'])
  })

  it('detects explicit date changes and rejects unrelated dates', () => {
    const before = revision({ title: '发布会定于 2026年12月20日 举行', excerpt: '主办方公告' })
    const after = revision({ id: 2, title: '发布会改期至 2026年12月25日 举行', excerpt: '主办方公告' })
    const diffs = diffRevisionPair(before, after)
    const date = diffs.find((item) => item.kind === 'date')
    expect(date).toMatchObject({ key: 'date', beforeValue: '2026-12-20', afterValue: '2026-12-25' })
    const unrelatedBefore = revision({ title: '苹果将于2026年12月20日发布新手机', excerpt: '科技频道报道' })
    const unrelatedAfter = revision({ id: 2, title: '行业年度会议定于2026年12月28日开幕', excerpt: '路透社消息' })
    expect(diffRevisionPair(unrelatedBefore, unrelatedAfter)).toEqual([])
  })

  it('detects finite status transitions and ignores negation or ambiguous text', () => {
    const before = revision({ title: '某旗舰手机将于下月发布', excerpt: '官方预热海报' })
    const after = revision({ id: 2, title: '某旗舰手机正式发布', excerpt: '官方海报' })
    const diffs = diffRevisionPair(before, after)
    expect(diffs.some((item) => item.kind === 'status' && item.key === 'status:release-state')).toBe(true)

    const negatedBefore = revision({ title: '某旗舰手机尚未发布，仍在预热', excerpt: '传闻称将于下月发布' })
    const stillNot = revision({ id: 2, title: '某旗舰手机仍未发布', excerpt: '官方称仍在准备' })
    expect(diffRevisionPair(negatedBefore, stillNot)).toEqual([])

    const mixed = revision({ title: '官方预告后又宣布正式发布', excerpt: '同一文本同时包含两个状态' })
    const mixedAfter = revision({ id: 2, title: '官方正式发布', excerpt: '确认' })
    expect(diffRevisionPair(mixed, mixedAfter)).toEqual([])
  })

  it('ignores pure reprints with identical text across sources', () => {
    const before = revision({ title: '同一通稿标题', excerpt: '同一通稿导语内容完全一致' })
    const after = revision({ id: 2, sourceId: 'src-b', title: '同一通稿标题', excerpt: '同一通稿导语内容完全一致' })
    expect(diffRevisionPair(before, after)).toEqual([])
  })

  it('builds an evidence-backed difference with parseable id and omits untrusted published time', () => {
    const before = revision({ title: '订单量 120 万台', excerpt: '季度数据', timeBasis: 'unknown', publishedAt: undefined })
    const after = revision({ id: 2, title: '订单量 150 万台', excerpt: '季度数据' })
    const [diff] = diffRevisionPair(before, after)
    expect(diff).toBeDefined()
    const difference = buildReportDifference(before, after, diff!)
    expect(difference.id).toBe(`${after.topicId}|number|qty:units|1|2`)
    expect(difference.before.publishedAt).toBeUndefined()
    expect(difference.before.observedAt).toBe(before.observedAt)
    expect(difference.after.publishedAt).toBe(after.publishedAt)
    expect(parseDifferenceId(difference.id)).toEqual({ topicId: 'topic-1', kind: 'number', key: 'qty:units', beforeId: 1, afterId: 2 })
    expect(parseDifferenceId('bad|number|qty:units|x|2')).toBeUndefined()
  })
})
