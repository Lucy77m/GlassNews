import { describe, expect, it } from 'vitest'
import type { SourceItem } from '@/contracts/glassnews'
import { buildChannelDirectory, buildGroupedChannelDirectory } from '@/lib/channel-directory'
import { formatCitationLabel, resolveDistinctSummary } from '@/lib/editorial-display'
import { DEFAULT_SETTINGS } from '@/settings/defaults'

describe('channel directory', () => {
  it('keeps enabled sources in category order and includes global media only in global mode', () => {
    const cn = buildGroupedChannelDirectory(DEFAULT_SETTINGS, [], [])
    expect(cn.find(({ category }) => category === 'culture')?.channels.map(({ label }) => label)).toContain('B站热门')
    expect(buildGroupedChannelDirectory(DEFAULT_SETTINGS, [], [], 'Pitchfork')).toEqual([])
    const global = { ...DEFAULT_SETTINGS, sources: { ...DEFAULT_SETTINGS.sources, networkMode: 'global' as const,
      // Off by default since R41 W2; readers can still turn it on.
      globalRssPresets: DEFAULT_SETTINGS.sources.globalRssPresets.map((preset) =>
        preset.id === 'pitchfork' ? { ...preset, enabled: true } : preset) } }
    const pitchfork = buildGroupedChannelDirectory(global, [], [], '  pItChFoRk ')
    expect(pitchfork).toHaveLength(1)
    expect(pitchfork[0]).toMatchObject({ category: 'culture', channels: [{ id: 'rss', label: 'Pitchfork' }] })
    expect(buildGroupedChannelDirectory(global, [], [], 'kr36')).toMatchObject([
      { category: 'tech', channels: [{ id: 'kr36', label: '36氪快讯' }] },
    ])
  })

  it('drops the aggregate RSS pseudo-entry so presets keep their real category', () => {
    // R6：`全部 RSS` 不再塞进「综合热榜」，预设按自身分类独立成行。
    const model = buildChannelDirectory(DEFAULT_SETTINGS, [], [])
    const labels = model.entries.map(({ label }) => label)
    expect(labels).not.toContain('全部 RSS')
    expect(model.customSubscriptions).toEqual([])
    expect(model.groups.find(({ category }) => category === 'sports')?.channels.map(({ label }) => label))
      .toContain('中新网体育')
  })

  it('keeps custom-only subscriptions in their own group instead of the hot board', () => {
    const settings = { ...DEFAULT_SETTINGS, sources: { ...DEFAULT_SETTINGS.sources, cnRssPresets: [],
      customRssUrls: ['https://reader.test/feed'] } }
    const model = buildChannelDirectory(settings, [], [], 'rss')
    expect(model.groups).toEqual([])
    expect(model.customSubscriptions).toMatchObject([
      { id: 'rss', label: 'reader.test', kind: 'custom_rss', feedUrl: 'https://reader.test/feed' },
    ])
    // 旧聚合入口已移出综合热榜。
    expect(buildGroupedChannelDirectory(settings, [], [], 'rss')).toEqual([])
  })
})

describe('editorial display', () => {
  it.each(['', '热度 2110118', '热 · 热度 420530', '热门事件 · 热度 45975190', '热搜指数 7524350', '抖音热点 · 热度 7717422', '1.2万', '12,345', '新消息发布！'])(
    'drops redundant summaries (%s)', (summary) => {
      expect(resolveDistinctSummary('新消息发布', summary)).toBeNull()
    },
  )

  it('drops nearly identical summaries and retains new information', () => {
    expect(resolveDistinctSummary('本周发布了详细的编辑部社区调查结果', '本周发布了详细的编辑部社区调查结果了。')).toBeNull()
    expect(resolveDistinctSummary('指数', '热度 ' + '9'.repeat(80) + ' 仍在上升')).toContain('仍在上升')
    expect(resolveDistinctSummary('新消息发布', '  新消息发布后，编辑部将公开调查原文。 ')).toBe('新消息发布后，编辑部将公开调查原文。')
  })

  it('uses the source order and media label instead of exposing the source ID', () => {
    const sources = [
      { id: 'src_first', platform: 'weibo' },
      { id: 'src_second', platform: 'rss', sourceLabel: 'Pitchfork' },
    ] as SourceItem[]
    expect(formatCitationLabel('src_second', sources)).toBe('[S2 · Pitchfork]')
    expect(formatCitationLabel('src_missing', sources)).toBe('[S#]')
  })
})
