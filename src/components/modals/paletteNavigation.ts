import { Bookmark, Flame, GitFork, Radio, Scale } from 'lucide-react'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { getPlatformAdapter } from '@/platform'
import { paperChoices } from '@/styles/desk-papers'
import { useI18n } from '@/i18n/useI18n'
import { type CommandItem, type PaletteCommandItemOptions } from './palette-types'

export function paletteNavigation(options: PaletteCommandItemOptions, t: ReturnType<typeof useI18n>['t']): CommandItem[] {
  const {
    clusters,
    activeClusterId,
    view,
    paperTheme,
    onSelectCluster,
    onSelectView,
    onSelectPaperTheme,
    onClose,
  } = options
    /* i18n-exempt-start: local full-text search synonym keywords stay Chinese */
  const topicItems: CommandItem[] = clusters.slice(0, 24).map((cluster) => {
    const cat = getClusterCategoryTheme(cluster)
    return {
      id: `topic-${cluster.id}`,
      group: 'topics',
      jump: { kind: 'topic', topicId: cluster.id },
      label: cluster.headline,
      subtitle: t('modals.heatSources', { label: cat.label, heatIndex: cluster.heatIndex, length: cluster.sources.length }),
      keywords: `${cluster.headline} ${cat.label} ${cluster.tags.join(' ')} 热点`,
      active: cluster.id === activeClusterId,
      platform: cluster.sources[0]?.platform,
      sourceLabel: cluster.sources[0]?.sourceLabel,
      icon: Flame,
      run: async () => {
        await onSelectCluster(cluster.id)
        onSelectView('realtime')
        onClose()
      },
    }
  })

  const viewItems: CommandItem[] = [
    {
      id: 'view-realtime',
      group: 'views',
      label: t('modals.switchToLiveHotspot'),
      subtitle: t('modals.viewCrossPlatformAggregationHot'),
      keywords: 'realtime 实时热点 首页 视图',
      shortcut: '1',
      active: view === 'realtime',
      icon: Flame,
      run: () => {
        onSelectView('realtime')
        onClose()
      },
    },
    {
      id: 'view-channels',
      group: 'views',
      label: t('modals.switchToPlatformsAndChannels'),
      subtitle: t('modals.browseTheCompleteHotList'),
      keywords: 'channels 平台与频道 热榜 正文 视图',
      shortcut: '2',
      active: view === 'channels',
      icon: Radio,
      run: () => {
        onSelectView('channels')
        onClose()
      },
    },
    {
      id: 'view-github',
      group: 'views',
      label: t('modals.switchToGithubOpenSource'),
      subtitle: t('modals.publicWarehouseListReadmeReleases'),
      keywords: 'github 仓库 开源 视图',
      shortcut: '3',
      active: view === 'github',
      icon: GitFork,
      run: () => {
        onSelectView('github')
        onClose()
      },
    },
    {
      id: 'view-watchlist',
      group: 'views',
      label: t('modals.switchToFollowAndCollect'),
      subtitle: t('modals.trackChangesInKeyHot'),
      keywords: '关注 收藏 稍后读 视图',
      shortcut: '4',
      active: view === 'watchlist',
      icon: Bookmark,
      run: () => {
        onSelectView('watchlist')
        onClose()
      },
    },
    {
      id: 'view-ai-desk',
      group: 'views',
      label: t('modals.switchToAiResearchAnd'),
      subtitle: t('modals.optionalMultiPartyCrossResearch'),
      keywords: 'ai_desk 研判 复盘 视图',
      shortcut: '5',
      active: view === 'ai_desk',
      icon: Scale,
      run: () => {
        onSelectView('ai_desk')
        onClose()
      },
    },
  ]

  if (!getPlatformAdapter().desktop?.github) {
    viewItems.splice(viewItems.findIndex((item) => item.id === 'view-github'), 1)
  }

  const themeItems: CommandItem[] = paperChoices().map((spec) => ({
    id: `theme-${spec.id}`,
    group: 'themes',
    label: t('modals.paper', { label: spec.label, inkLabel: spec.inkLabel }),
    subtitle: spec.description,
    keywords: `${spec.label} ${spec.inkLabel} ${spec.id} 纸面 墨色 主题`,
    active: paperTheme === spec.id,
    themeSwatch: {
      canvas: spec.palette.canvas,
      sheet: spec.palette.sheet,
      accent: spec.palette.accent,
    },
    run: () => {
      onSelectPaperTheme(spec.id)
      onClose()
    },
  }))

    /* i18n-exempt-end */
  return [...topicItems, ...viewItems, ...themeItems]
}
