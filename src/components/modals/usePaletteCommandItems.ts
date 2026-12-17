import { useMemo } from 'react'
import {
  ArrowLeftRight,
  Bookmark,
  Download,
  FileSearch,
  Flame,
  GitFork,
  Globe,
  HelpCircle,
  Maximize2,
  Minimize2,
  Newspaper,
  PanelRight,
  Plus,
  Radio,
  RefreshCw,
  Scale,
  Settings,
} from 'lucide-react'
import type { NetworkMode, Platform, TopicCluster } from '@/contracts/glassnews'
import type { SearchDocKind, SearchHit, SearchQueryResult } from '@/contracts/r8'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { platformName } from '@/lib/format'
import type { ViewId } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { PAPER_THEMES, type PaperThemeId } from '@/styles/palette'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

const KIND_LABELS: Record<SearchDocKind, string> = {
  get topic() { return tr('modals.hotTopics') },
  get source() { return tr('modals.sourceEntry') },
  get article() { return tr('modals.textCache') },
  get saved() { return tr('common.collectArticles') },
  get highlight() { return tr('common.highlightExcerpt') },
  github: 'GitHub',
  get debate() { return tr('modals.collisionOfOpinions') },
}

export type CommandGroupId = 'search' | 'topics' | 'views' | 'themes' | 'actions'

export type CommandItem = {
  id: string
  group: CommandGroupId
  label: string
  subtitle?: string
  keywords: string
  shortcut?: string
  active?: boolean
  themeSwatch?: { canvas: string; sheet: string; accent: string }
  icon?: typeof Flame
  run: () => void | Promise<void>
}

export type PaletteCommandItemOptions = {
  query: string
  searchResult: SearchQueryResult | null
  clusters: TopicCluster[]
  activeClusterId: string
  view: ViewId
  paperTheme: PaperThemeId
  focusMode: boolean
  rightRailCollapsed: boolean
  canOpenContrast: boolean
  networkMode: NetworkMode
  onSelectReading: (tab: 'saved' | 'highlights', id: string, url: string) => void
  onSelectDebate: (id: string) => void
  onSelectCluster: (id: string) => void | Promise<void>
  onSelectSource?: (hit: {
    url: string
    title: string
    platform?: Platform
    sourceLabel?: string
    topicId?: string
  }) => void
  onSelectView: (view: ViewId) => void
  onSelectPaperTheme: (theme: PaperThemeId) => void
  onSyncAll?: () => void
  onToggleNetworkMode?: () => void
  onToggleFocusMode: () => void
  onToggleRightRail: () => void
  onOpenContrast: () => void
  onOpenBriefing?: () => void
  onOpenCapture: () => void
  onOpenExport: () => void
  onOpenSettings: () => void
  onOpenHelp: () => void
  onClose: () => void
  setHighlightedId: (id: string | null) => void
  setPreview: (hit: SearchHit) => void
}

export function usePaletteCommandItems(options: PaletteCommandItemOptions): CommandItem[] {
  const {
    query,
    searchResult,
    clusters,
    activeClusterId,
    view,
    paperTheme,
    focusMode,
    rightRailCollapsed,
    canOpenContrast,
    networkMode,
    onSelectReading,
    onSelectDebate,
    onSelectCluster,
    onSelectSource,
    onSelectView,
    onSelectPaperTheme,
    onSyncAll,
    onToggleNetworkMode,
    onToggleFocusMode,
    onToggleRightRail,
    onOpenContrast,
    onOpenBriefing,
    onOpenCapture,
    onOpenExport,
    onOpenSettings,
    onOpenHelp,
    onClose,
    setHighlightedId,
    setPreview,
  } = options
  const { t } = useI18n()
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const modKey = isMac ? '⌘' : 'Ctrl'

  const allItems = useMemo<CommandItem[]>(() => {
    const trimmedQuery = query.trim()
    const hits = searchResult?.hits ?? []
    const searchItems: CommandItem[] = trimmedQuery
      ? hits.map((hit) => {
          const kindLabel = KIND_LABELS[hit.kind]
          const sourceText =
            hit.sourceLabel ||
            (hit.platform ? platformName(hit.platform as Platform) : kindLabel)
          const prefix = hit.matchedTranslation
            ? t('modals.hitTranslation', { kindLabel })
            : sourceText !== kindLabel
              ? `${kindLabel} · ${sourceText}`
              : kindLabel
          return {
            id: `search-${hit.docId}`,
            group: 'search',
            label: hit.title,
            subtitle: hit.snippet ? `${prefix} · ${hit.snippet}` : prefix,
            keywords: `${trimmedQuery} ${hit.title} ${hit.snippet}`,
            icon: FileSearch,
            run: async () => {
              const standalone = hit.kind === 'source' && (!hit.url || !hit.platform || hit.platform === 'manual')
              if (hit.kind === 'article' || standalone) {
                setHighlightedId(`search-${hit.docId}`)
                setPreview(hit)
                return
              }
              if (hit.kind === 'topic') {
                await onSelectCluster(hit.entityId)
                onSelectView('realtime')
              } else if (hit.kind === 'github') {
                sessionStorage.setItem('gn-search-repo',hit.entityId)
                window.dispatchEvent(new Event('gn-search-repo'))
                onSelectView('github')
              } else if (hit.kind === 'debate') {
                onSelectDebate(hit.docId.slice('debate:'.length))
              } else if (hit.kind==='saved'||hit.kind==='highlight') {
                onSelectReading(hit.kind==='saved'?'saved':'highlights',hit.entityId,hit.url??'')
              } else if (hit.url && onSelectSource) {
                onSelectSource({
                  url: hit.url,
                  title: hit.title,
                  platform: hit.platform as Platform | undefined,
                  sourceLabel: hit.sourceLabel,
                })

              }
              onClose()
            },
          }
        })
      : []

    /* i18n-exempt-start: local full-text search synonym keywords stay Chinese */
    const topicItems: CommandItem[] = clusters.slice(0, 24).map((cluster) => {
      const cat = getClusterCategoryTheme(cluster)
      return {
        id: `topic-${cluster.id}`,
        group: 'topics',
        label: cluster.headline,
        subtitle: t('modals.heatSources', { label: cat.label, heatIndex: cluster.heatIndex, length: cluster.sources.length }),
        keywords: `${cluster.headline} ${cat.label} ${cluster.tags.join(' ')} 热点`,
        active: cluster.id === activeClusterId,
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

    const themeItems: CommandItem[] = PAPER_THEMES.map((spec) => ({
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

    const actionItems: CommandItem[] = [
      ...(onSyncAll
        ? [
            {
              id: 'action-sync-all',
              group: 'actions' as const,
              label: t('modals.refreshRealTimeHotspotsImmediately'),
              subtitle:
                networkMode === 'global'
                  ? t('modals.concurrentlySynchronizeDomesticSourcesOverse')
                  : t('modals.concurrentSynchronizationOfEnabledDomestic'),
              keywords: 'sync refresh 刷新 同步 热点',
              icon: RefreshCw,
              run: () => {
                onClose()
                onSyncAll()
              },
            },
          ]
        : []),
      ...(onToggleNetworkMode
        ? [
            {
              id: 'action-toggle-network-mode',
              group: 'actions' as const,
              label:
                networkMode === 'global'
                  ? t('modals.switchToPureDomesticDirect')
                  : t('modals.switchToGlobalAllSource'),
              subtitle:
                networkMode === 'global'
                  ? t('modals.switchBackToDisplayingOnly')
                  : t('modals.overlayHackerNewsGithubTrending'),
              keywords: 'network global cn direct 全球 国内 网络模式 切换',
              icon: Globe,
              run: () => {
                onClose()
                onToggleNetworkMode()
              },
            },
          ]
        : []),
      {
        id: 'action-focus',
        group: 'actions',
        label: focusMode ? t('shell.exitFocusAria') : t('modals.enterFocusedReadingMode'),
        subtitle: focusMode ? t('modals.restoreLeftAndRightSidebar') : t('modals.closeTheDoubleSidebarsAnd'),
        keywords: 'focus 专注 阅读 全屏 收起 边栏',
        shortcut: isMac ? '⌘⇧F' : 'Ctrl+Shift+F',
        active: focusMode,
        icon: focusMode ? Minimize2 : Maximize2,
        run: () => {
          onToggleFocusMode()
          onClose()
        },
      },
      {
        id: 'action-right-rail',
        group: 'actions',
        label: rightRailCollapsed ? t('modals.expandTheListBarOn') : t('modals.collapseTheRightListBar'),
        subtitle: t('modals.switchTheRightListAnd'),
        keywords: 'rail 右侧栏 折叠 展开',
        shortcut: isMac ? '⌘⇧\\' : 'Ctrl+Shift+\\',
        icon: PanelRight,
        run: () => {
          onToggleRightRail()
          onClose()
        },
      },
      ...(canOpenContrast
        ? [
            {
              id: 'action-contrast',
              group: 'actions' as const,
              label: t('modals.openChineseAndEnglishBilingual'),
              subtitle: t('modals.readRepresentativeViewsAndSources'),
              keywords: 'contrast 双语对照 中英 对比',
              icon: ArrowLeftRight,
              run: () => {
                onClose()
                onOpenContrast()
              },
            },
          ]
        : []),
      ...(onOpenBriefing
        ? [
            {
              id: 'action-briefing',
              group: 'actions' as const,
              label: t('modals.openTodaySQuickGlance'),
              subtitle: t('modals.viewLocallyAggregatedTodayS'),
              keywords: 'briefing 今日速览 晨报 日报 简报',
              icon: Newspaper,
              run: () => {
                onClose()
                onOpenBriefing()
              },
            },
          ]
        : []),
      {
        id: 'action-capture',
        group: 'actions',
        label: t('modals.importNewMaterialLink'),
        subtitle: t('modals.importArticleLinksOrText'),
        keywords: 'capture 导入 素材 添加 新建',
        icon: Plus,
        run: () => {
          onClose()
          onOpenCapture()
        },
      },
      ...(clusters.length > 0
        ? [
            {
              id: 'action-export',
              group: 'actions' as const,
              label: t('modals.exportReportsAndPosters'),
              subtitle: t('modals.exportMarkdownDocumentsOrGenerate'),
              keywords: 'export 导出 报告 海报 markdown',
              icon: Download,
              run: () => {
                onClose()
                onOpenExport()
              },
            },
          ]
        : []),
      {
        id: 'action-settings',
        group: 'actions',
        label: t('modals.openWorkbenchSettings'),
        subtitle: t('modals.manageDomesticInformationSourcesFilter'),
        keywords: 'settings 设置 信源 过滤 偏好 字体 密钥',
        shortcut: `${modKey}+,`,
        icon: Settings,
        run: () => {
          onClose()
          onOpenSettings()
        },
      },
      {
        id: 'action-help',
        group: 'actions',
        label: t('modals.instructionsForUseAndTerminology'),
        subtitle: t('modals.viewZeroKeyHotspotAcquisition'),
        keywords: 'help 帮助 术语 说明',
        icon: HelpCircle,
        run: () => {
          onClose()
          onOpenHelp()
        },
      },
    ]

    /* i18n-exempt-end */

    return [...searchItems, ...topicItems, ...viewItems, ...themeItems, ...actionItems]
  }, [
    activeClusterId,
    canOpenContrast,
    clusters,
    focusMode,
    isMac,
    modKey,
    networkMode,
    onClose,
    onOpenBriefing,
    onOpenCapture,
    onOpenContrast,
    onOpenExport,
    onOpenHelp,
    onOpenSettings,
    onSelectCluster, onSelectDebate,onSelectReading,
    onSelectPaperTheme,
    onSelectSource,
    onSelectView,
    onSyncAll,
    onToggleFocusMode,
    onToggleNetworkMode,
    onToggleRightRail,
    paperTheme,
    query,
    rightRailCollapsed,
    searchResult,
    setHighlightedId,
    setPreview,
    t,
    view,
  ])

  return allItems
}
