import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.1.2' }, ipcMain: { handle: vi.fn() } }))

import type { RuleBacktestInput } from '@/contracts/r35'
import { matchRuleConditions } from '@/contracts/automation-match'
import { backtestRule, localDay } from '../../electron/backend/rule-backtest'
import { listBackendClusters } from '../../electron/backend/topic-store'
import { parseBacktestInput } from '../../electron/ipc/domains/r35-signal-ipc'
import { addTopics, daysAgo, makeRule, memoryDb, NOW } from './support-topics'

const TOPICS = [
  { id: 'a', headline: '固态电池量产', at: daysAgo(0.1), heat: 90, platforms: ['cls', 'weibo'] },
  { id: 'b', headline: '球赛结果公布', at: daysAgo(2), heat: 40 },
  { id: 'c', headline: '电池回收新规', at: daysAgo(3), heat: 20 },
  { id: 'd', headline: '城市降雨', at: daysAgo(5), heat: 60 },
  { id: 'e', headline: '电池股大涨', at: daysAgo(20), heat: 70 },
]
const input = (conditions: Parameters<typeof makeRule>[1], days: RuleBacktestInput['days'] = 7, mute = false): RuleBacktestInput =>
  ({ conditions: makeRule('x', conditions).conditions, actions: { mute }, days })
const seeded = () => { const db = memoryDb(); addTopics(db, TOPICS); return db }

/** 所有普通表的完整内容；试跑前后必须一模一样。 */
function dump(db: DatabaseSync) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name").all()
  return JSON.stringify(tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${String(name)}"`).all()]))
}

afterEach(() => { vi.unstubAllGlobals() })

describe('R35 规则试跑', () => {
  it('命中数与真实匹配函数一致，并按范围截取', () => {
    const db = seeded()
    for (const conditions of [{ keywords: ['电池'] }, { minHeatIndex: 50 }, { keywords: ['电池'], excludeKeywords: ['回收'] }, { platforms: ['weibo'] },
      { matchMode: 'any' as const, keywords: ['降雨'], minHeatIndex: 80 }, {}]) {
      for (const days of [1, 7, 30] as const) {
        const inRange = listBackendClusters(undefined, db).filter(({ updatedAt }) => updatedAt >= daysAgo(days))
        const result = backtestRule(db, input(conditions, days), [], NOW)
        expect(result.total).toBe(inRange.length)
        expect(result.matched).toBe(inRange.filter((cluster) => matchRuleConditions(input(conditions).conditions, cluster)).length)
        expect(result.daily.reduce((sum, { count }) => sum + count, 0)).toBe(result.matched)
      }
    }
  })

  it('按天分布连续、含 0 的日子，样例说明命中的条件与词', () => {
    const result = backtestRule(seeded(), input({ keywords: ['电池', '芯片'], minHeatIndex: 50 }, 7), [], NOW)
    expect(result.daily).toHaveLength(8)
    expect(result.daily.at(-1)).toEqual({ date: localDay(NOW), count: 1 })
    expect(result.samples).toMatchObject([{ id: 'a', hits: [{ kind: 'keywords', words: ['电池'] }, { kind: 'heat' }] }])
    expect(result.estimated).toEqual(['heat'])
    expect(result.oldestKept).toBe(daysAgo(20))
    expect(backtestRule(seeded(), input({ keywords: ['电池'] }), [], NOW).estimated).toEqual([])
  })

  it('静音规则只算额外少看的；重叠不含自己和停用的规则', () => {
    const rules = [makeRule('m', { keywords: ['回收'] }, { mute: true }), makeRule('p', { keywords: ['量产'] }), makeRule('off', { keywords: ['电池'] }, { mute: true }, false), makeRule('self', { keywords: ['电池'] }, { mute: true })]
    const result = backtestRule(seeded(), { ...input({ keywords: ['电池'] }, 7, true), ruleId: 'self' }, rules, NOW)
    expect(result).toMatchObject({ matched: 2, newlyMuted: 1 })
    expect(result.samples.map(({ id }) => id)).toEqual(['a'])
    expect(result.overlaps).toEqual([{ id: 'm', name: '规则 m', count: 1 }, { id: 'p', name: '规则 p', count: 1 }])
  })

  it('不写数据库，不联网', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const db = seeded()
    const before = dump(db)
    const changes = db.prepare('SELECT total_changes() AS n').get()!.n
    db.exec('PRAGMA query_only = ON')
    backtestRule(db, input({ keywords: ['电池'] }, 30, true), [makeRule('m', { keywords: ['回收'] }, { mute: true, autoBookmark: true, desktopNotify: true, webhookChannelIds: ['w'] })], NOW)
    expect(dump(db)).toBe(before)
    expect(db.prepare('SELECT total_changes() AS n').get()!.n).toBe(changes)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('空库返回 0；输入只接受已知的天数', () => {
    expect(backtestRule(memoryDb(), input({ keywords: ['电池'] }), [], NOW)).toMatchObject({ total: 0, matched: 0, samples: [] })
    expect(parseBacktestInput({ days: 365, conditions: {}, actions: {} })).toBeNull()
    expect(parseBacktestInput(null)).toBeNull()
    expect(parseBacktestInput({ days: 7, ruleId: 'r', conditions: { keywords: ['甲', 3], minHeatIndex: '5' }, actions: { mute: true, desktopNotify: true } }))
      .toMatchObject({ days: 7, ruleId: 'r', actions: { mute: true }, conditions: { keywords: ['甲'], minHeatIndex: 5 } })
  })
})
