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
  { value: 'all', label: '全部' },
  { value: 'topics', label: '热点' },
  { value: 'sources', label: '信源' },
  { value: 'articles', label: '正文' },
  { value: 'saved', label: '收藏' },
  { value: 'highlights', label: '摘录' },
  { value: 'github', label: 'GitHub' },
  { value: 'debates', label: '辩论' },
]

const TIME_RANGE_OPTIONS: Array<{ value: SearchTimeRange; label: string }> = [
  { value: 'all', label: '不限时间' },
  { value: '24h', label: '24h' },
  { value: '7d', label: '7天' },
  { value: '30d', label: '30天' },
]

const KIND_LABELS: Record<SearchDocKind, string> = {
  topic: '热点专题',
  source: '信源条目',
  article: '正文缓存',
  saved: '收藏文章',
  highlight: '高亮摘录',
  github: 'GitHub',
  debate: '观点碰撞',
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
  search: '本地全文检索',
  topics: '实时热点专题',
  views: '导航视图',
  themes: '纸面与墨色',
  actions: '常用操作',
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
            ? `${kindLabel} · 命中译文`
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

    const topicItems: CommandItem[] = clusters.slice(0, 24).map((cluster) => {
      const cat = getClusterCategoryTheme(cluster)
      return {
        id: `topic-${cluster.id}`,
        group: 'topics',
        label: cluster.headline,
        subtitle: `${cat.label} · 热度 ${cluster.heatIndex} · ${cluster.sources.length} 条信源`,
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
        label: '切换到实时热点',
        subtitle: '查看跨平台聚合热点与多源脉络',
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
        label: '切换到平台与频道',
        subtitle: '按平台浏览完整热榜与站内正文阅读',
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
        label: '切换到 GitHub 开源',
        subtitle: '公开仓库榜单、README、Releases 与本地追踪',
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
        label: '切换到关注与收藏',
        subtitle: '追踪重点热点变化并离线精读收藏文章',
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
        label: '切换到 AI 研判台',
        subtitle: '可选的多方交叉研判与预测复盘记录',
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
      label: `纸面：${spec.label} · ${spec.inkLabel}`,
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
              label: '立即刷新实时热点',
              subtitle:
                networkMode === 'global'
                  ? '并发同步国内源、海外公开源与官方 RSS 订阅'
                  : '并发同步已启用的国内直连源与自定义订阅',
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
                  ? '切换为纯国内直连模式'
                  : '切换为全球全源模式',
              subtitle:
                networkMode === 'global'
                  ? '切回仅展示国内 11 个高速直连公开源'
                  : '叠加 Hacker News / GitHub Trending / 海外官方 RSS 与中外温差',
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
        label: focusMode ? '退出专注阅读模式' : '进入专注阅读模式',
        subtitle: focusMode ? '恢复左右侧栏布局' : '收起双侧栏，居中专注阅读当前正文',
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
        label: rightRailCollapsed ? '展开右侧列表栏' : '收起右侧列表栏',
        subtitle: '切换右侧列表与检视分栏显示状态',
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
              label: '打开中英文双语对照',
              subtitle: '并排阅读中文与英文代表性观点及出处',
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
              label: '打开今日速览',
              subtitle: '查看本地聚合的今日热点、提权词命中与 GitHub 新版速览',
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
        label: '导入新素材 / 链接',
        subtitle: '将文章链接或文本导入当前或新建议题',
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
              label: '导出报告与海报',
              subtitle: '导出 Markdown 文稿或生成出版物长图',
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
        label: '打开工作台设置',
        subtitle: '管理国内信源、过滤词、纸面墨色、排版尺度与可选模型',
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
        label: '使用说明与术语速查',
        subtitle: '查看零密钥热点获取、正文阅读与快捷键说明',
        keywords: 'help 帮助 术语 说明',
        icon: HelpCircle,
        run: () => {
          onClose()
          onOpenHelp()
        },
      },
    ]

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
            placeholder="搜索本机新闻标题、正文缓存、切换视图或命令…"
            aria-label="搜索新闻或命令"
            className="gn-ui min-w-0 w-full bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
          />
          {searchingLocal && (
            <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">检索中…</span>
          )}
          {searchFailed && (
            <button
              type="button"
              className="gn-meta shrink-0 rounded-[var(--r-sm)] px-2 py-1 text-[var(--vermilion)] hover:bg-[var(--vermilion-soft)]"
              onClick={() => {
                retry()
                inputRef.current?.focus()
              }}
            >本地检索失败，重试</button>
          )}
          {!searchingLocal && searchResult && query.trim().length > 0 && (
            <span className="gn-meta shrink-0 rounded-[var(--r-pill)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-0.5 text-[12px] text-[var(--ink-subtle)]">
              {searchResult.mode === 'fts5' ? 'FTS5' : '精准'} · {searchResult.tookMs}ms
            </span>
          )}
          <kbd className="gn-kbd shrink-0">Esc</kbd>
        </div>

        <div
          aria-label="检索范围与时间筛选"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] bg-[var(--surface-tint)]/60 px-4 py-2"
        >
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="检索范围">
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
          <div className="flex items-center gap-1" role="group" aria-label="时间范围">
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
          aria-label="搜索与命令结果列表"
          className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-2 py-2 pb-4"
        >
          {groupedSections.length === 0 ? (
            <div className="gn-caption px-4 py-10 text-center text-[var(--ink-subtle)]">
              {searchingLocal ? '正在检索本机内容…'
                : searchFailed ? '暂时无法检索本机内容，请重试。'
                : !query.trim() ? '输入关键词，在所选范围内搜索。'
                : filteredSearch ? '所选范围内没有匹配结果，请调整关键词或筛选条件。'
                : `未找到匹配「${query}」的本机新闻、正文缓存或操作`}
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
                                    aria-label="当前项"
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
              <span>选择</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="gn-kbd">
                <CornerDownLeft size={11} />
              </kbd>
              <span>打开</span>
            </span>
          </div>
          <span role="status" className="tabular-nums">
            {searchingLocal ? '检索中…' : searchFailed ? '本地检索失败' : `${filteredItems.length} 项结果`}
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
      aria-label="全站搜索与快速跳转面板"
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
