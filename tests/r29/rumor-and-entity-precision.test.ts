import { describe, expect, it } from 'vitest'
import { classifyRumorText, classifySourceRumorSignal, isUnverifiedRumorText } from '@/core/rumor-pure'
import {
  MAX_ENTITY_LENGTH,
  extractCoreEntity,
  extractEntityCandidates,
  suggestHotEntities,
} from '@/core/entity-extract-pure'
import { formatRelativeTime } from '@/i18n'

function makeUrl(host: string, path: string): URL {
  return new URL(`https://${host}/${path}`)
}

describe('R29 W1 · 传闻观察室口径归一', () => {
  it('补齐「？不实 / ：不实 / 不实 / 假的 / 并非事实」辟谣线索归 debunked', () => {
    for (const title of [
      '某公司回应裁员传闻？不实',
      '官方回应：不实',
      '网传某品牌倒闭消息不实',
      '网传视频是假的',
      '公司声明：相关传言并非事实',
    ]) {
      expect(classifyRumorText(title), title).toBe('debunked')
    }
    const signal = classifySourceRumorSignal({
      id: 'd1',
      url: makeUrl('example.com', 'd1'),
      platform: 'weibo',
      title: '官方回应：不实',
      excerpt: '网传消息引发关注',
    } as never)
    expect(signal.signal).toBe('debunked')
  })

  it('移除超宽「或将」并排除行业预测/分析/人物观点文', () => {
    expect(classifyRumorText('某机构预测：明年行业或将被收购')).toBe('none')
    expect(classifyRumorText('分析师观点：AI 芯片行业展望与竞争分析')).toBe('none')
    expect(classifyRumorText('人物观点：企业家谈行业未来或将迎来转折')).toBe('none')
    expect(classifyRumorText('疑似新机曝光：预计下月发布')).toBe('none')
    expect(classifyRumorText('网传某厂将裁员 30%', '消息人士称正在推进')).toBe('rumor')
    expect(classifyRumorText('网传某明星或将退圈', '知情人士透露')).toBe('rumor')
    expect(classifyRumorText('某公司官方确认新产品上市日期')).toBe('confirmed')
  })

  it('列表层通过同源 helper 判定未证实传闻，消除口径漂移', () => {
    expect(isUnverifiedRumorText('网传某厂裁员', '消息人士称')).toBe(true)
    expect(isUnverifiedRumorText('官方辟谣：网传消息不实', '')).toBe(false)
    expect(isUnverifiedRumorText('公司官方确认新功能上线', '')).toBe(false)
    expect(isUnverifiedRumorText('行业展望：明年或将被收购', '')).toBe(false)
  })
})

describe('R29 W1 · 实体档案真实体提取与热词建议', () => {
  it('优先提取版本号/本体词典真实实体且不超过 24 字符', () => {
    expect(extractCoreEntity({ headline: 'OpenAI 发布 GPT-6.3，性能超越前代' })).toBe('GPT-6.3')
    expect(extractCoreEntity({ headline: 'OpenAI 宣布新一轮组织调整' })).toBe('OpenAI')
    expect(extractCoreEntity({ headline: '豆包评价中国历史前十五的昏君' })).toBe('豆包')
    expect(extractCoreEntity({ headline: 'DeepSeek-V3 开源引发讨论' })).toBe('DeepSeek-V3')

    const candidates = extractEntityCandidates({ headline: 'OpenAI 发布 GPT-6.3，性能超越前代' })
    expect(candidates).toContain('GPT-6.3')
    expect(candidates).toContain('OpenAI')
    for (const candidate of candidates) expect(Array.from(candidate).length).toBeLessThanOrEqual(MAX_ENTITY_LENGTH)
  })

  it('绝不把整句标题当实体，无真实体时返回空字符串', () => {
    const headline = '某地发布暴雨红色预警并启动应急响应全市中小学停课'
    const entity = extractCoreEntity({ headline })
    expect(entity).not.toBe(headline)
    expect(entity).toBe('')
    expect(extractCoreEntity({ headline: '社区周末市集活动回顾' })).toBe('')
  })

  it('支持 AI 标签兜底候选与近 7 天热词频次建议', () => {
    expect(extractEntityCandidates({ headline: '某实验室发布新成果', aiTags: ['openai'] })).toContain('OpenAI')

    const nowMs = Date.parse('2026-12-21T12:00:00.000Z')
    const recent = new Date(nowMs - 2 * 86_400_000).toISOString()
    const old = new Date(nowMs - 12 * 86_400_000).toISOString()
    const hot = suggestHotEntities([
      { headline: 'OpenAI 发布 GPT-6.3 模型', updatedAt: recent },
      { headline: 'OpenAI 新模型 GPT-6.3 基准测试第一', updatedAt: recent },
      { headline: '豆包评价中国历史前十五的昏君', updatedAt: recent },
      { headline: '特斯拉发布新款电池', updatedAt: old },
    ], { nowMs, days: 7, limit: 5 })
    expect(hot[0]).toBe('GPT-6.3')
    expect(hot).toContain('OpenAI')
    expect(hot).toContain('豆包')
    expect(hot).not.toContain('特斯拉')
  })
})

describe('R29 W1 · 相对时间「刚刚」四语等价', () => {
  it('小于 60 秒返回四语 time.justNow，超过 60 秒回落到分钟', () => {
    const now = Date.parse('2026-12-21T12:00:00.000Z')
    const justNow = new Date(now - 30_000).toISOString()
    expect(formatRelativeTime(justNow, 'zh-CN', now)).toBe('刚刚')
    expect(formatRelativeTime(justNow, 'en-US', now)).toBe('Just now')
    expect(formatRelativeTime(justNow, 'ja-JP', now)).toBe('たった今')
    expect(formatRelativeTime(justNow, 'ko-KR', now)).toBe('방금 전')

    const minuteAgo = new Date(now - 60_000).toISOString()
    expect(formatRelativeTime(minuteAgo, 'zh-CN', now)).toBe('1 分钟前')
  })
})
