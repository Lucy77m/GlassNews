import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  ArrowLeftRight,
  Bookmark,
  Check,
  CornerDownLeft,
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
  Search,
  Settings,
} from 'lucide-react'
import type { NetworkMode, Platform, TopicCluster } from '@/contracts/glassnews'
import type {
  SearchDocKind,
  SearchHit,
  SearchScope,
  SearchTimeRange,
} from '@/contracts/r8'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { platformName } from '@/lib/format'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import type { ViewId } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { PAPER_THEMES, type PaperThemeId } from '@/styles/palette'
import { CachedArticlePreview } from './CachedArticlePreview'
import { usePaletteSearch } from './usePaletteSearch'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

type CommandPaletteModalProps = {
  clusters: TopicCluster[]
  activeClusterId: string
  view: ViewId
  paperTheme: PaperThemeId
  focusMode: boolean
  rightRailCollapsed: boolean
  canOpenContrast?: boolean
  networkMode?: NetworkMode
  exiting?: boolean
  onSelectReading:(tab:"saved"|"highlights",id:string,url:string)=>void
  onSelectDebate:(id:string)=>void
  onSelectCluster: (id: string) => void | Promise<void>
  onSelectSource?: (hit: { url: string; title: string; platform?: Platform; sourceLabel?: string; topicId?: string }) => void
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
}

const SCOPE_OPTIONS: Array<{ value: SearchScope; label: string }> = [
  { value: 'all', get label() { return tr('common.all') } },
  { value: 'topics', get label() { return tr('modals.hotspot') } },
  { value: 'sources', get label() { return tr('modals.source') } },
  { value: 'articles', get label() { return tr('modals.text') } },
  { value: 'saved', get label() { return tr('modals.collect') } },
  { value: 'highlights', get label() { return tr('modals.extract') } },
  { value: 'github', label: 'GitHub' },
  { value: 'debates', get label() { return tr('modals.debate') } },
]

const TIME_RANGE_OPTIONS: Array<{ value: SearchTimeRange; label: string }> = [
  { value: 'all', get label() { return tr('modals.noTimeLimit') } },
  { value: '24h', label: '24h' },
  { value: '7d', get label() { return tr('modals.7Days') } },
  { value: '30d', get label() { return tr('modals.30Days') } },
]

const KIND_LABELS: Record<SearchDocKind, string> = {
  get topic() { return tr('modals.hotTopics') },
  get source() { return tr('modals.sourceEntry') },
  get article() { return tr('modals.textCache') },
  get saved() { return tr('common.collectArticles') },
  get highlight() { return tr('common.highlightExcerpt') },
  github: 'GitHub',
  get debate() { return tr('modals.collisionOfOpinions') },
}

type CommandGroupId = 'search' | 'topics' | 'views' | 'themes' | 'actions'

type CommandItem = {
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

const GROUP_LABELS: Record<CommandGroupId, string> = {
  get search() { return tr('modals.localFullTextSearch') },
  get topics() { return tr('modals.realTimeHotTopics') },
  get views() { return tr('modals.navigationView') },
  get themes() { return tr('modals.paperAndInk') },
  get actions() { return tr('modals.commonOperations') },
}

const GROUP_ORDER: CommandGroupId[] = ['search', 'topics', 'views', 'themes', 'actions']

export function CommandPaletteModal({
  clusters,
  activeClusterId,
  view,
  paperTheme,
  focusMode,
  rightRailCollapsed,
  canOpenContrast = false,
  networkMode = 'cn-direct',
  exiting = false,
  onSelectDebate, onSelectReading,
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
}: CommandPaletteModalProps) {
  const { t } = useI18n()
  
  const cardRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<SearchScope>('all')
  const [timeRange, setTimeRange] = useState<SearchTimeRange>('all')
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const { searchResult, searchingLocal, searchFailed, retry } = usePaletteSearch(query, scope, timeRange)
  const filteredSearch = scope !== 'all' || timeRange !== 'all'

  const [preview, setPreview] = useState<SearchHit | null>(null)
  const returnToResults = () => {
    setPreview(null)
    window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
  }
  useDialogFocus(cardRef, preview ? returnToResults : onClose, !exiting)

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
    view,
  ])

  const filteredItems = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    // Built-ins and live clusters cannot satisfy scope/time filters.
    if (filteredSearch) return allItems.filter((item) => item.group === 'search')
    if (!trimmed) return allItems
    const tokens = trimmed.split(/\s+/).filter(Boolean)
    return allItems.filter((item) => {
      if (item.group === 'search') return true
      const haystack = `${item.label} ${item.subtitle ?? ''} ${item.keywords}`.toLowerCase()
      return tokens.every((tok) => haystack.includes(tok))
    })
  }, [allItems, query, filteredSearch])

  // Local hits arrive after built-in commands. Preserve a deliberate choice
  // instead of allowing the insertion to silently retarget the Enter key.
  const highlightedIdx = Math.max(0, filteredItems.findIndex((item) => item.id === highlightedId))

  useEffect(() => {
    const target = itemRefs.current[highlightedIdx]
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'nearest' })
    }
  }, [highlightedIdx, query, scope, timeRange, searchResult, preview])

  const groupedSections = useMemo(() => {
    let cursor = 0
    return GROUP_ORDER.map((groupId) => {
      const items = filteredItems.filter((item) => item.group === groupId)
      const indexed = items.map((item) => ({ item, index: cursor++ }))
      return { groupId, label: GROUP_LABELS[groupId], entries: indexed }
    }).filter((section) => section.entries.length > 0)
  }, [filteredItems])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (filteredItems.length === 0) return
      setHighlightedId(filteredItems[(highlightedIdx + 1) % filteredItems.length].id)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (filteredItems.length === 0) return
      setHighlightedId(filteredItems[(highlightedIdx - 1 + filteredItems.length) % filteredItems.length].id)
      return
    }
    if (event.key === 'Enter') {
      if (filteredItems.length === 0) return
      event.preventDefault()
      const selected = filteredItems[highlightedIdx] ?? filteredItems[0]
      selected?.run()
    }
  }

  const results = !preview && (
    <>
        <div className="flex items-center gap-2.5 border-b border-[var(--rule)] px-4 py-3">
          <Search size={16} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden />
          <input
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls="command-results"
            aria-activedescendant={
              filteredItems[highlightedIdx] ? `command-${filteredItems[highlightedIdx].id}` : undefined
            }
            data-autofocus
            ref={inputRef}
            value={query}
            onKeyDown={handleKeyDown}
            onChange={(event) => {
              setHighlightedId(null)
              setQuery(event.target.value)
            }}
            placeholder={t('modals.searchLocalNewsTitlesText')}
            aria-label={t('modals.searchForNewsOrOrders')}
            className="gn-ui min-w-0 w-full bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
          />
          {searchingLocal && (
            <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">{t('modals.searching')}</span>
          )}
          {searchFailed && (
            <button
              type="button"
              className="gn-meta shrink-0 rounded-[var(--r-sm)] px-2 py-1 text-[var(--vermilion)] hover:bg-[var(--vermilion-soft)]"
              onClick={() => {
                retry()
                inputRef.current?.focus()
              }}
            >{t('modals.localRetrievalFailedTryAgain')}</button>
          )}
          {!searchingLocal && searchResult && query.trim().length > 0 && (
            <span className="gn-meta shrink-0 rounded-[var(--r-pill)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-0.5 text-[12px] text-[var(--ink-subtle)]">
              {searchResult.mode === 'fts5' ? 'FTS5' : t('modals.accurate')} · {searchResult.tookMs}ms
            </span>
          )}
          <kbd className="gn-kbd shrink-0">Esc</kbd>
        </div>

        <div
          aria-label={t('modals.searchScopeAndTimeFilter')}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] bg-[var(--surface-tint)]/60 px-4 py-2"
        >
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('modals.searchScope')}>
            {SCOPE_OPTIONS.map((opt) => {
              const active = scope === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setHighlightedId(null)
                    setScope(opt.value)
                    inputRef.current?.focus()
                  }}
                  aria-pressed={active}
                  className={cn(
                    'cursor-pointer rounded-[var(--r-pill)] px-2.5 py-0.5 text-[12px] font-medium transition-colors',
                    active
                      ? 'bg-[var(--ink)] text-[var(--surface)]'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]',
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
          <div className="flex items-center gap-1" role="group" aria-label={t('modals.timeRange')}>
            {TIME_RANGE_OPTIONS.map((opt) => {
              const active = timeRange === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setHighlightedId(null)
                    setTimeRange(opt.value)
                    inputRef.current?.focus()
                  }}
                  aria-pressed={active}
                  className={cn(
                    'cursor-pointer rounded-[var(--r-pill)] px-2 py-0.5 text-[12px] transition-colors',
                    active
                      ? 'border border-[var(--rule-strong)] bg-[var(--surface)] font-medium text-[var(--ink)]'
                      : 'text-[var(--ink-subtle)] hover:text-[var(--ink)]',
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        <div
          role="listbox"
          id="command-results"
          aria-busy={searchingLocal}
          aria-label={t('modals.searchAndCommandResultLists')}
          className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-2 py-2 pb-4"
        >
          {groupedSections.length === 0 ? (
            <div className="gn-caption px-4 py-10 text-center text-[var(--ink-subtle)]">
              {searchingLocal ? t('modals.retrievingLocalContent')
                : searchFailed ? t('modals.unableToRetrieveLocalContent')
                : !query.trim() ? t('modals.enterKeywordsToSearchWithin')
                : filteredSearch ? t('modals.thereAreNoMatchingResults')
                : t('modals.noLocalNewsBodyCache', { query })}
            </div>
          ) : (
            <div className="space-y-3">
              {groupedSections.map((section) => (
                <div key={section.groupId}>
                  <div className="gn-meta px-2.5 pb-1 font-medium text-[var(--ink-subtle)]">
                    {section.label}
                  </div>
                  <div className="space-y-0.5">
                    {section.entries.map(({ item, index }) => {
                      const highlighted = index === highlightedIdx
                      const Icon = item.icon
                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            itemRefs.current[index] = el
                          }}
                          type="button"
                          role="option"
                          id={`command-${item.id}`}
                          tabIndex={-1}
                          aria-selected={highlighted}
                          onMouseMove={() => setHighlightedId(item.id)}
                          onClick={item.run}
                          className={cn(
                            'flex w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--r-sm)] px-2.5 py-2 text-left transition-colors duration-100',
                            highlighted
                              ? 'bg-[var(--accent-soft)] text-[var(--ink)]'
                              : 'text-[var(--ink)] hover:bg-[var(--surface-tint)]',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {item.themeSwatch ? (
                              <span
                                aria-hidden
                                className="flex size-5 shrink-0 items-center justify-center rounded-[5px] border border-[var(--rule-strong)]"
                                style={{ backgroundColor: item.themeSwatch.sheet }}
                              >
                                <span
                                  className="size-2.5 rounded-full"
                                  style={{ backgroundColor: item.themeSwatch.accent }}
                                />
                              </span>
                            ) : Icon ? (
                              <Icon
                                size={15}
                                className={cn(
                                  'shrink-0',
                                  highlighted || item.active
                                    ? 'text-[var(--accent)]'
                                    : 'text-[var(--ink-muted)]',
                                )}
                                aria-hidden
                              />
                            ) : null}

                            <div className="min-w-0">
                              <div className="gn-ui flex items-center gap-2 truncate font-medium">
                                <span className="truncate">{item.label}</span>
                                {item.active && (
                                  <Check
                                    size={13}
                                    className="shrink-0 text-[var(--accent)]"
                                    aria-label={t('modals.currentItem')}
                                  />
                                )}
                              </div>
                              {item.subtitle && (
                                <div className="gn-meta truncate text-[var(--ink-subtle)]">
                                  {item.subtitle}
                                </div>
                              )}
                            </div>
                          </div>

                          {item.shortcut && (
                            <kbd className="gn-kbd shrink-0 tabular-nums">{item.shortcut}</kbd>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="gn-meta flex items-center justify-between border-t border-[var(--rule)] bg-[var(--surface-tint)]/75 px-4 py-2 text-[var(--ink-subtle)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="gn-kbd">↑↓</kbd>
              <span>{t('modals.choose')}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="gn-kbd">
                <CornerDownLeft size={11} />
              </kbd>
              <span>{t('modals.open')}</span>
            </span>
          </div>
          <span role="status" className="tabular-nums">
            {searchingLocal ? t('modals.searching') : searchFailed ? t('modals.localSearchFailed') : t('modals.results', { length: filteredItems.length })}
          </span>
        </div>
    </>
  )

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-start justify-center bg-[var(--scrim)] px-4 pt-[max(60px,11vh)] pb-6 backdrop-blur-[3px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('modals.siteWideSearchAndQuick')}
    >
      <div
        ref={cardRef}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          'flex max-h-[min(72vh,calc(100vh-92px))] w-[min(620px,92vw)] flex-col overflow-hidden rounded-[var(--r-lg)] border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-popover)]',
          exiting ? 'animate-modal-out' : 'animate-modal-in',
        )}
      >
        {preview ? (
          <CachedArticlePreview hit={preview} query={query} onBack={returnToResults} onClose={onClose} />
        ) : (
          results
        )}
      </div>
    </div>
  )
}
