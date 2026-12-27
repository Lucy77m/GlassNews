import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.1.2' } }))

import { backtestRule } from '../electron/backend/rule-backtest'
import { addTopics, daysAgo, makeRule, memoryDb, NOW } from './r35/support-topics'

export function median(run: () => unknown, times = 7): number {
  const spent = Array.from({ length: times }, () => { const start = performance.now(); run(); return performance.now() - start })
  return spent.sort((a, b) => a - b)[Math.floor(times / 2)]!
}

it('3000 话题 × 7 天试跑中位数不超过 300ms', () => {
  const db = memoryDb()
  addTopics(db, Array.from({ length: 3000 }, (_, i) => ({
    id: `t${i}`, headline: `第${i}条 ${i % 5 ? '新能源汽车产业' : '固态电池'}观察与市场分析报道`, at: daysAgo((i % 700) / 100),
    heat: i % 100, platforms: ['cls', 'weibo', 'zhihu'].slice(0, 1 + (i % 3)),
  })))
  const rules = Array.from({ length: 10 }, (_, i) => makeRule(`r${i}`, { keywords: [`第${i}`, '市场'] }, { mute: i < 3 }))
  const input = { conditions: makeRule('x', { keywords: ['固态电池', '芯片'], minHeatIndex: 10 }).conditions, actions: { mute: true }, days: 7 as const }
  expect(backtestRule(db, input, rules, NOW).total).toBe(3000)
  expect(median(() => backtestRule(db, input, rules, NOW))).toBeLessThanOrEqual(300)
})
