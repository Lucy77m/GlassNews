import { expect, it } from 'vitest'
import { frontPageDeck } from '@/views/pulse/front-page-deck'

it('omits only wholly promotional decks', () => {
  for (const text of [
    '关注公众号并扫码进群，回复“资料”即可免费领取完整版，数量有限先到先得。',
    '点击上方蓝字关注我们，设为星标不错过每一次更新，转发本文可参与抽奖。',
  ]) {
    expect(frontPageDeck('标题', text)).toBeNull()
    const mixed = text + '本周六起，图书馆将延长开放时间。'
    expect(frontPageDeck('标题', mixed)).toBe(mixed)
  }
})
