import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({ root: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => stub.root, getVersion: () => '0.1.2', getLocale: () => 'zh-CN' },
  dialog: { showMessageBoxSync: vi.fn(() => 0), showErrorBox: vi.fn(), showOpenDialogSync: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => false }, ipcMain: { handle: vi.fn() },
}))

import type { InterestRule } from '@/contracts/r35'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import { getCurationSourceKeys } from '@/core/personal-curation-pure'
import { clearInterests, dropInterest, interestState, putInterest, setInterestsPaused } from '@/lib/interest-actions'
import { interestChoices, interestTier, MAX_INTERESTS, prepareInterestMatch, prepareInterestTier, rankByInterests, sanitizeInterests } from '@/lib/interests'
import { explainVisible } from '@/lib/topic-visibility'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { importMobileBackupV4 } from '@/mobile/engine'
import { cloneDefaultSettings } from '@/settings/constants'
import { sanitizeSettings } from '@/settings/sanitize-settings'
import { countInterestImpact } from '../../electron/backend/rule-backtest'
import { buildFullWorkspaceBackup, restoreFullWorkspaceBackupPayload } from '../../electron/backup-service'
import { addTopics, daysAgo, memoryDb, NOW } from './support-topics'

const now = daysAgo(0)
const source = (id: string, platform: SourceItem['platform'], title: string) => ({
  id, url: `https://example.test/${id}`, platform, region: 'cn', title, excerpt: '', publishedAt: now, capturedAt: now,
  contentHash: id, rawPayload: '{}', sentiment: 'neutral', sourceLabel: `来源 ${platform}`,
} as unknown as SourceItem)
const topic = (id: string, headline: string, platforms: SourceItem['platform'][] = ['cls']): TopicCluster => ({
  id, headline, neutralSummary: headline, tags: [], category: 'tech', heatIndex: 50, temperatureGapScore: 0, temperatureGapLabel: '',
  sparkline24h: [], cnStances: [], enStances: [], hasDebate: false, hasSwarm: false, updatedAt: now,
  sources: platforms.map((platform) => source(`${id}-${platform}`, platform, headline)),
})
const keyOf = (platform: SourceItem['platform']) => getCurationSourceKeys(source('k', platform, ''))[0]!
const rule = (kind: InterestRule['kind'], value: string, stance: InterestRule['stance']): InterestRule => ({ kind, value, stance, createdAt: now })
const ids = (list: { id: string }[]) => list.map(({ id }) => id).join('')
const topics = [topic('a', '城市降雨'), topic('b', '电池量产', ['weibo']), topic('c', '球赛结果', ['cls', 'weibo']), topic('d', '电池与球赛'), topic('e', 'OpenAI 发布模型', ['zhihu'])]

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

describe('R35 三档排序', () => {
  it('没有偏好、暂停、或没有命中时返回原数组', () => {
    expect(rankByInterests(topics, undefined)).toBe(topics)
    expect(rankByInterests(topics, [])).toBe(topics)
    expect(rankByInterests(topics, [rule('keyword', '电池', 'more')], true)).toBe(topics)
    expect(rankByInterests(topics, [rule('keyword', '不存在', 'more')])).toBe(topics)
  })

  it('想多看在前、少看在后，档内保持原序，不丢话题', () => {
    expect(ids(rankByInterests(topics, [rule('keyword', '电池', 'more')]))).toBe('bdace')
    expect(ids(rankByInterests(topics, [rule('keyword', '电池', 'less')]))).toBe('acebd')
    expect(ids(rankByInterests(topics, [rule('keyword', '电池', 'more'), rule('entity', 'OpenAI', 'less')]))).toBe('bdace')
  })

  it('同时命中两边互相抵消；用户置顶始终最前', () => {
    const rules = [rule('keyword', '电池', 'more'), rule('keyword', '球赛', 'less')]
    expect(ids(rankByInterests(topics, rules))).toBe('badec')
    expect(interestTier(prepareInterestMatch(rules)(topics[3]!))).toBe('offset')
    expect(ids(rankByInterests(topics, rules, false, (id) => id === 'c'))).toBe('cbade')
  })

  it('来源：任一来源即可想多看，全部来源都少看才下沉', () => {
    expect(ids(rankByInterests(topics, [rule('source', keyOf('weibo'), 'more')]))).toBe('bcade')
    expect(ids(rankByInterests(topics, [rule('source', keyOf('weibo'), 'less')]))).toBe('acdeb')
  })

  it('实体按别名和完整单词匹配', () => {
    const hit = (value: string, headline: string) => prepareInterestMatch([rule('entity', value, 'more')])(topic('x', headline)).more.length > 0
    expect(hit('OpenAI', 'ChatGPT 更新')).toBe(true)
    expect(hit('英伟达', 'Nvidia ships chips')).toBe(true)
    expect(hit('AMD', 'camden market')).toBe(false)
    expect(hit('Acme', 'Acme 财报')).toBe(true)
  })

  it('整表排序的快速判定与逐条解释的判定一致', () => {
    const headlines = ['城市降雨', 'camden c++ (电池)', 'AMD 发布 C++ 工具', 'xAI 与 OpenAI 竞争', 'maxai 产品', '英伟达财报', 'Nvidia.', 'a.b 与 axb']
    const values = ['C++', '(电池)', 'a.b', 'AMD', 'xAI', 'OpenAI', '英伟达', '降雨', '[x', '财报']
    const pool = values.flatMap((value) => (['keyword', 'entity'] as const).map((kind) => ({ kind, value })))
    const all = headlines.flatMap((headline, i) => [topic(`${i}`, headline), topic(`${i}w`, headline, ['weibo', 'cls'])])
    for (let seed = 0; seed < 300; seed += 1) {
      const rules = pool.filter((_, i) => (seed * 7 + i * 13) % 5 === 0).map(({ kind, value }, i) => rule(kind, value, (seed + i) % 2 ? 'more' : 'less'))
      if (seed % 3 === 0) rules.push(rule('source', keyOf('weibo'), seed % 2 ? 'more' : 'less'))
      const tierOf = prepareInterestTier(rules)
      const match = prepareInterestMatch(rules)
      for (const item of all) expect(tierOf(item)).toBe(interestTier(match(item)))
    }
  })

  it('菜单只给出能命中这条新闻的实体与关键词，且不重复', () => {
    const { entities, keywords } = interestChoices(topics[4]!)
    expect(entities).toContain('OpenAI')
    expect(keywords.map((word) => word.toLowerCase())).not.toContain('openai')
    for (const value of entities) expect(prepareInterestMatch([rule('entity', value, 'more')])(topics[4]!).more).toHaveLength(1)
    for (const value of keywords) expect(prepareInterestMatch([rule('keyword', value, 'more')])(topics[4]!).more).toHaveLength(1)
  })
})

describe('R35 偏好的保存与解释', () => {
  it('默认空；改选另一边覆盖旧选择；可撤销、暂停、清空；上限 200', () => {
    const base = cloneDefaultSettings()
    expect(base.reading).toMatchObject({ interests: [], interestsPaused: false })
    const more = putInterest(base, rule('keyword', '电池', 'more'))
    expect(interestState(more, rule('keyword', '电池', 'more'))).toBe('present')
    const less = putInterest(more, rule('keyword', '电池', 'less'))
    expect(less.reading.interests).toEqual([rule('keyword', '电池', 'less')])
    expect(dropInterest(less, rule('keyword', '电池', 'more')).reading.interests).toEqual([])
    expect(setInterestsPaused(less, true).reading).toMatchObject({ interestsPaused: true, interests: less.reading.interests })
    expect(clearInterests(less).reading.interests).toEqual([])
    const full = { ...base, reading: { ...base.reading, interests: Array.from({ length: MAX_INTERESTS }, (_, i) => rule('keyword', `词${i}`, 'more')) } }
    expect(interestState(full, rule('keyword', '新词', 'more'))).toBe('full')
    expect(interestState(full, rule('keyword', '词1', 'less'))).toBe('ready')
  })

  it('清理坏数据、重复项和超出上限的旧记录', () => {
    expect(sanitizeInterests('x')).toEqual([])
    expect(sanitizeInterests([null, { kind: 'x', value: 'a', stance: 'more' }, { kind: 'source', value: '乱写', stance: 'more' }, { kind: 'keyword', value: ' ', stance: 'more' },
      { kind: 'keyword', value: 'A', stance: 'more', createdAt: 'bad' }, { kind: 'keyword', value: 'a', stance: 'less', createdAt: now, extra: 1 }]))
      .toEqual([rule('keyword', 'a', 'less')])
    const many = sanitizeInterests(Array.from({ length: MAX_INTERESTS + 5 }, (_, i) => rule('keyword', `词${i}`, 'more')))
    expect(many).toHaveLength(MAX_INTERESTS)
    expect(many.at(-1)!.value).toBe(`词${MAX_INTERESTS + 4}`)
  })

  it('解释列出命中的偏好与抵消；置顶话题不提偏好', () => {
    const rules = { mutedKeywords: [], boostKeywords: [], automation: [] }
    const interests = [rule('keyword', '电池', 'more'), rule('keyword', '球赛', 'less')]
    expect(explainVisible(topics[1]!, rules, { interests })).toEqual([{ kind: 'interest', tier: 'more', more: [interests[0]], less: [] }, { kind: 'hotboard', prefer: false }])
    expect(explainVisible(topics[3]!, rules, { interests })).toEqual([{ kind: 'interest', tier: 'offset', more: [interests[0]], less: [interests[1]] }])
    expect(explainVisible(topics[1]!, rules, { interests, pinned: true })).toEqual([{ kind: 'pinned' }, { kind: 'hotboard', prefer: false }])
    expect(explainVisible(topics[0]!, rules, { interests })).toEqual([])
  })

  it('最近 7 天影响数逐条对应，只读', () => {
    const db = memoryDb()
    addTopics(db, [{ id: 'a', headline: '电池量产', at: daysAgo(1) }, { id: 'b', headline: '电池回收', at: daysAgo(3) }, { id: 'c', headline: '电池旧闻', at: daysAgo(20) }, { id: 'd', headline: '降雨', at: daysAgo(2) }])
    db.exec('PRAGMA query_only = ON')
    expect(countInterestImpact(db, [rule('keyword', '降雨', 'less'), rule('keyword', '电池', 'more'), rule('source', keyOf('cls'), 'more')], NOW))
      .toEqual({ days: 7, total: 3, counts: [1, 2, 3] })
  })
})

describe('R35 偏好与备份', () => {
  const interests = [{ ...rule('source', keyOf('weibo'), 'more'), label: '微博', origin: '电池量产' }, rule('entity', 'OpenAI', 'less')]

  it('桌面备份往返后偏好不变，移动端读取不报错', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-r35-interests-'))
    dirs.push(dir)
    stub.root = dir
    const base = cloneDefaultSettings()
    const file = join(dir, 'settings.json')
    writeFileSync(file, JSON.stringify({ ...base, reading: { ...base.reading, interests, interestsPaused: true } }))
    const db = memoryDb()
    const backup = JSON.parse(JSON.stringify(buildFullWorkspaceBackup(db)))
    writeFileSync(file, JSON.stringify(base))
    expect(restoreFullWorkspaceBackupPayload(backup, { dbInstance: db })).toMatchObject({ ok: true })
    expect(sanitizeSettings(JSON.parse(readFileSync(file, 'utf8'))).reading).toMatchObject({ interests, interestsPaused: true })

    const repo = new InMemoryMobileRepository()
    await repo.init()
    const before = await repo.getSettings()
    await expect(importMobileBackupV4(repo, backup)).resolves.toBeDefined()
    expect(Object.keys(await repo.getSettings()).sort()).toEqual(Object.keys(before).sort())
  })
})
