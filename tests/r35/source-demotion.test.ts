import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.1.2' } }))

import { migrateDatabase } from '../../electron/backend/database'
import { loadSourceLabelKeys } from '../../electron/backend/source-label-keys'
import { rankPersonalCuratedClusters } from '@/core/personal-curation-pure'
import type { TopicCluster } from '@/contracts/glassnews'
import { isScrollResetResidue } from '@/lib/scroll-top'
import { cloneDefaultSettings } from '@/settings/constants'
import { clearLegacyDownweight, enableLegacyDownweight, legacyDownweightRows, restoreDemotedSource } from '@/settings/source-demotion'

function seed() {
  const db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  const source = db.prepare(`INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES (?, ?, ?, 'cn', ?, '', '2026-12-26', '2026-12-26', ?, '{}', 'neutral', 'unknown', ?)`)
  const add = (id: string, platform: string, label: string) => source.run(id, `https://example.org/${id}`, platform, id, id, label)
  add('w', 'weibo', '微博热搜')
  add('r1', 'rss', '甲报')
  add('r2', 'rss', '乙报')
  add('r3', 'rss', '同名')
  add('r4', 'rss', '同名')
  add('x', 'manual', '手动')
  const feed = db.prepare("INSERT INTO feeds(id, url, title) VALUES (?, ?, ?)")
  for (const [id, title] of [['fa', '甲报'], ['fb', '乙报'], ['fc', '同名'], ['fd', '同名']]) feed.run(id!, `https://f.example/${id}`, title!)
  const link = db.prepare('INSERT INTO feed_sources(feed_id, source_id) VALUES (?, ?)')
  link.run('fa', 'r1')
  link.run('fb', 'r1') // 同一篇文章也在乙报订阅里
  link.run('fb', 'r2')
  link.run('fc', 'r3')
  link.run('fd', 'r4')
  return db
}

const cluster = (id: string, platform: string) => ({ id, headline: id, sources: [{ id, platform, title: id, excerpt: '' }] }) as unknown as TopicCluster

describe('来源名到稳定键', () => {
  it('只返回能唯一对应的来源', () => {
    expect(loadSourceLabelKeys(seed())).toEqual({ weibo: 'adapter:weibo', 微博热搜: 'adapter:weibo', 甲报: 'feed:fa', 乙报: 'feed:fb' })
  })
})

describe('旧降权标签', () => {
  const settings = cloneDefaultSettings()
  settings.sources.downweightedSources = ['微博热搜', '不存在']
  const keys = { 微博热搜: 'adapter:weibo' }
  const order = (value: typeof settings) =>
    rankPersonalCuratedClusters([cluster('a', 'weibo'), cluster('b', 'zhihu')], value.sources.demotedSources, [], () => false).map(({ id }) => id)

  it('不会静默生效，确认后才改变顺序', () => {
    expect(order(settings)).toEqual(['a', 'b'])
    expect(legacyDownweightRows(settings, keys)).toEqual([{ label: '微博热搜', key: 'adapter:weibo' }, { label: '不存在' }])
    const enabled = enableLegacyDownweight(settings, '微博热搜', 'adapter:weibo')
    expect(enabled.sources).toMatchObject({ demotedSources: ['adapter:weibo'], downweightedSources: ['不存在'] })
    expect(order(enabled)).toEqual(['b', 'a'])
    expect(order(restoreDemotedSource(enabled, 'adapter:weibo'))).toEqual(['a', 'b'])
  })

  it('可逐个或全部清除', () => {
    expect(clearLegacyDownweight(settings, '不存在').sources.downweightedSources).toEqual(['微博热搜'])
    expect(clearLegacyDownweight(settings).sources.downweightedSources).toEqual([])
    expect(clearLegacyDownweight(settings, '其他')).toBe(settings)
  })
})

describe('置顶残留', () => {
  it('只在动画途中突然回退到顶部附近时补回 0', () => {
    expect(isScrollResetResidue(400, 50, 40)).toBe(true) // 动画最快时
    expect(isScrollResetResidue(668, 4, 40)).toBe(true) // 动画将停时
    expect(isScrollResetResidue(400, 440, 40)).toBe(false) // 正常前进
    expect(isScrollResetResidue(400, 0, 40)).toBe(false) // 已经在顶部
    expect(isScrollResetResidue(400, 200, 40)).toBe(false) // 程序滚到别处
    expect(isScrollResetResidue(30, 4, 0)).toBe(false) // 动画还没开始
  })
})
