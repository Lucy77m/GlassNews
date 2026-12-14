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
  PanelRight,
  Plus,
  Radio,
  RefreshCw,
  Scale,
  Search,
  Settings,
} from 'lucide-react'
import type { BackendSearchHit } from '@/contracts/backend'
import type { NetworkMode, Platform, TopicCluster } from '@/contracts/glassnews'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { platformName } from '@/lib/format'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import type { ViewId } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { PAPER_THEMES, type PaperThemeId } from '@/styles/palette'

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
  onSelectCluster: (id: string) => void
  onSelectSource?: (hit: { url: string; title: string; platform?: Platform; sourceLabel?: string; topicId?: string }) => void
  onSelectView: (view: ViewId) => void
  onSelectPaperTheme: (theme: PaperThemeId) => void
  onSyncAll?: () => void
  onToggleNetworkMode?: () => void
  onToggleFocusMode: () => void
  onToggleRightRail: () => void
  onOpenContrast: () => void
  onOpenCapture: () => void
  onOpenExport: () => void
  onOpenSettings: () => void
  onOpenHelp: () => void
  onClose: () => void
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
  run: () => void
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
  onSelectCluster,
  onSelectSource,
  onSelectView,
  onSelectPaperTheme,
  onSyncAll,
  onToggleNetworkMode,
  onToggleFocusMode,
  onToggleRightRail,
  onOpenContrast,
  onOpenCapture,
  onOpenExport,
  onOpenSettings,
  onOpenHelp,
  onClose,
}: CommandPaletteModalProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [query, setQuery] = useState('')
  const [highlightedIdx, setHighlightedIdx] = useState(0)
  const [localHits, setLocalHits] = useState<BackendSearchHit[]>([])
  const [searchingLocal, setSearchingLocal] = useState(false)

  useDialogFocus(cardRef, onClose)

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const modKey = isMac ? '⌘' : 'Ctrl'

  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) {
      setLocalHits([])
      setSearchingLocal(false)
      return
    }
    let active = true
    setSearchingLocal(true)
    const timer = window.setTimeout(() => {
      void getPlatformAdapter()
        .backend.searchLocal({ query: trimmed, limit: 12 })
        .then((hits) => {
          if (active) setLocalHits(hits)
        })
        .catch(() => {
          if (active) setLocalHits([])
        })
        .finally(() => {
          if (active) setSearchingLocal(false)
        })
    }, 120)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [query])

  const allItems = useMemo<CommandItem[]>(() => {
    const trimmedQuery = query.trim()
    const searchItems: CommandItem[] = trimmedQuery
      ? localHits.map((hit) => ({
          id: `search-${hit.kind}-${hit.id}`,
          group: 'search',
          label: hit.title,
          subtitle: `${hit.kind === 'topic' ? '热点专题' : hit.kind === 'article' ? '正文缓存' : hit.platform ? hit.sourceLabel || platformName(hit.platform) : '信源'} · ${hit.snippet}`,
          keywords: `${trimmedQuery} ${hit.title} ${hit.snippet}`,
          icon: FileSearch,
          run: () => {
            if (hit.kind === 'topic') {
              onSelectCluster(hit.topicId ?? hit.id)
              onSelectView('realtime')
            } else if (hit.url && onSelectSource) {
              onSelectSource({
                url: hit.url,
                title: hit.title,
                platform: hit.platform,
                sourceLabel: hit.sourceLabel,
                topicId: hit.topicId,
              })
            } else if (hit.topicId) {
              onSelectCluster(hit.topicId)
              onSelectView('realtime')
            }
            onClose()
          },
        }))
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
        run: () => {
          onSelectCluster(cluster.id)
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
    localHits,
    modKey,
    onClose,
    onOpenCapture,
    onOpenContrast,
    onOpenExport,
    onOpenHelp,
    onOpenSettings,
    onSelectCluster,
    onSelectPaperTheme,
    onSelectSource,
    onSelectView,
    onSyncAll,
    onToggleFocusMode,
    onToggleRightRail,
    paperTheme,
    query,
    rightRailCollapsed,
    view,
  ])

  const filteredItems = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) return allItems
    const tokens = trimmed.split(/\s+/).filter(Boolean)
    return allItems.filter((item) => {
      if (item.group === 'search') return true
      const haystack = `${item.label} ${item.subtitle ?? ''} ${item.keywords}`.toLowerCase()
      return tokens.every((tok) => haystack.includes(tok))
    })
  }, [allItems, query])

  useEffect(() => {
    setHighlightedIdx(0)
  }, [query])

  useEffect(() => {
    if (highlightedIdx >= filteredItems.length) {
      setHighlightedIdx(Math.max(0, filteredItems.length - 1))
    }
  }, [filteredItems.length, highlightedIdx])

  useEffect(() => {
    const target = itemRefs.current[highlightedIdx]
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'nearest' })
    }
  }, [highlightedIdx])

  const groupedSections = useMemo(() => {
    let cursor = 0
    return GROUP_ORDER.map((groupId) => {
      const items = filteredItems.filter((item) => item.group === groupId)
      const indexed = items.map((item) => ({ item, index: cursor++ }))
      return { groupId, label: GROUP_LABELS[groupId], entries: indexed }
    }).filter((section) => section.entries.length > 0)
  }, [filteredItems])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (filteredItems.length === 0) return
      setHighlightedIdx((prev) => (prev + 1) % filteredItems.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (filteredItems.length === 0) return
      setHighlightedIdx((prev) => (prev - 1 + filteredItems.length) % filteredItems.length)
      return
    }
    if (event.key === 'Enter') {
      if (filteredItems.length === 0) return
      event.preventDefault()
      const selected = filteredItems[highlightedIdx] ?? filteredItems[0]
      selected?.run()
    }
  }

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
        onKeyDown={handleKeyDown}
        className={cn(
          'flex max-h-[min(72vh,calc(100vh-92px))] w-[min(620px,92vw)] flex-col overflow-hidden rounded-[var(--r-lg)] border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-popover)]',
          exiting ? 'animate-modal-out' : 'animate-modal-in',
        )}
      >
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
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索本机新闻标题、正文缓存、切换视图或命令…"
            aria-label="搜索新闻或命令"
            className="gn-ui w-full bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
          />
          {searchingLocal && (
            <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">检索中…</span>
          )}
          <kbd className="gn-kbd shrink-0">Esc</kbd>
        </div>

        <div
          role="listbox"
          id="command-results"
          aria-label="搜索与命令结果列表"
          className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-2 py-2 pb-4"
        >
          {groupedSections.length === 0 ? (
            <div className="gn-caption px-4 py-10 text-center text-[var(--ink-subtle)]">
              未找到匹配「{query}」的本机新闻、正文缓存或操作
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
                          onMouseEnter={() => setHighlightedIdx(index)}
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
          <span className="tabular-nums">{filteredItems.length} 项结果</span>
        </div>
      </div>
    </div>
  )
}
