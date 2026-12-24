import { describe, expect, it } from 'vitest'
import { frontPageDeck } from '@/views/pulse/front-page-deck'

const title = '研究团队公布新型电池循环测试数据'
const body = '研究人员在零下二十度环境完成五百次循环，容量保持率为百分之八十六，原始数据已公开。'

describe('R31 W3 lead summary', () => {
  it('uses the stored summary word for word', () => {
    expect(frontPageDeck(title, body)).toBe(body)
    expect(frontPageDeck(title, `  ${body} `)).toBe(body)
  })

  it('drops the repeated headline and keeps only what follows it', () => {
    expect(frontPageDeck(title, `【${title}】${body}`)).toBe(body)
    expect(frontPageDeck(title, `${title}。${body}`)).toBe(body)
  })

  it('drops board labels and heat figures around a real summary', () => {
    expect(frontPageDeck(title, `UP主: 某实验室 · 128万播放 · ${body}`)).toBe(body)
  })

  it.each([
    ['nothing', undefined], ['blank', '   '], ['the headline', title], ['the headline with a mark', title + '。'],
    ['a board label', '百度实时热搜'], ['a heat figure', '抖音热点 · 1234万热度'], ['a heat score', 'B站热搜 · 热度 983211'],
    ['a board and the headline', `虎扑步行街 · ${title}`], ['a short remainder', title + '。合成文本，仅供离线测量。'],
  ])('shows nothing for %s', (_name, summary) => {
    expect(frontPageDeck(title, summary)).toBeNull()
  })

  it('accepts a full sentence in other languages and rejects a fragment', () => {
    const english = 'The team completed five hundred cycles at minus twenty degrees and published the raw data.'
    expect(frontPageDeck('New battery test data released', english)).toBe(english)
    expect(frontPageDeck('New battery test data released', 'Battery news today')).toBeNull()
  })
})
