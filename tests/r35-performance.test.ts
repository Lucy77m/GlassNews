import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.1.2' } }))

import { backtestRule } from '../electron/backend/rule-backtest'
import { listBackendClusters } from '../electron/backend/topic-store'
import { rankByInterests } from '@/lib/interests'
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

it('200 条偏好 × 3000 话题重排中位数不超过 30ms', () => {
  const db = memoryDb()
  addTopics(db, Array.from({ length: 3000 }, (_, i) => ({
    id: `t${i}`, headline: `第${i}条 OpenAI 与新能源汽车产业观察与市场分析报道`, at: daysAgo((i % 700) / 100), platforms: ['cls', 'weibo', 'zhihu'].slice(0, 1 + (i % 3)),
  })))
  const topics = listBackendClusters(undefined, db)
  const kinds = ['keyword', 'entity', 'source'] as const
  const rules = Array.from({ length: 200 }, (_, i) => ({
    kind: kinds[i % 3]!, value: i % 3 === 2 ? `feed:f${i}` : i < 6 ? `第${i}` : `${String.fromCodePoint(0x4e00 + i * 37)}${i % 2 ? '市场' : ' lab'}`, stance: i % 2 ? 'more' as const : 'less' as const, createdAt: daysAgo(0),
  }))
  expect(rankByInterests(topics, rules)).toHaveLength(3000)
  const spent = median(() => rankByInterests(topics, rules))
  process.stdout.write(`R35 interests 200x3000 ${spent.toFixed(1)}ms\n`)
  expect(spent).toBeLessThanOrEqual(30)
})
