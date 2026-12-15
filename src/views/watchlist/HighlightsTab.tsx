import {showToast as reportHighlightError} from '@/lib/toast-store'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  BookOpen,
  Copy,
  Download,
  ExternalLink,
  FolderOutput,
  Highlighter,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import type { Platform, SourceItem } from '@/contracts/glassnews'
import type { ArticleHighlight, HighlightColor } from '@/contracts/r8'
import { buildHighlightsDigestMarkdown } from '@/lib/export-markdown'
import { formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { formatCitationQuote } from '@/lib/highlight-anchor'
import {
  emitHighlightsChanged,
  subscribeHighlightsChanged,
} from '@/lib/use-article-highlights'
import { cn } from '@/lib/utils'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

export type HighlightColorFilter = 'all' | HighlightColor

const COLOR_LABELS: Record<HighlightColor, string> = {
  amber: '琥珀',
  pine: '松绿',
  vermilion: '朱砂',
}

function highlightToSourceItem(hl: ArticleHighlight): SourceItem {
  return {
    id: `hl-src-${hl.id}`,
    platform: (hl.platform || 'rss') as Platform,
    sourceLabel: hl.sourceLabel,
    region: 'cn',
    title: hl.articleTitle || hl.articleUrl,
    excerpt: hl.quoteText,
    url: hl.articleUrl,
    publishedAt: hl.createdAt,
    engagementScore: 0,
    sentiment: 'neutral',
  }
}

export interface HighlightsWallState {
  highlights: ArticleHighlight[]
  loading: boolean
  colorFilter: HighlightColorFilter
  setColorFilter: (color: HighlightColorFilter) => void
  searchQuery: string
  setSearchQuery: (q: string) => void
  filteredHighlights: ArticleHighlight[]
  selectedId: string
  setSelectedId: (id: string) => void
  activeHighlight: ArticleHighlight | null
  readingHighlight: ArticleHighlight | null
  setReadingHighlight: (hl: ArticleHighlight | null) => void
  updateHighlightItem: (id: string, patch: { color?: HighlightColor; note?: string }) => Promise<void>
  deleteHighlightItem: (id: string) => Promise<void>
}

export function useHighlightsWallState(enabled: boolean,initial?:ArticleHighlight): HighlightsWallState {
  const [highlights, setHighlights] = useState<ArticleHighlight[]>([])
  const [loading, setLoading] = useState(false)
  const [colorFilter, setColorFilter] = useState<HighlightColorFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedId, setSelectedId] = useState(initial?.id??'')
  const [readingHighlight, setReadingHighlight] = useState<ArticleHighlight | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const list = await getPlatformAdapter().highlights.list({ limit: 400 })
      if(initial&&!list.some(row=>row.id===initial.id)){
        const target=(await getPlatformAdapter().highlights.list({articleUrl:initial.articleUrl,limit:500})).find(h=>h.id===initial.id)
        if(target) list.unshift(target)
      }
      setHighlights(list)
    } catch {
      reportHighlightError('批注读取失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [initial])

  useEffect(() => {
    if (!enabled) return
    void reload()
    return subscribeHighlightsChanged(() => {
      void reload()
    })
  }, [enabled, reload])

  const filteredHighlights = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return highlights.filter((item) => {
      if (colorFilter !== 'all' && item.color !== colorFilter) return false
      if (!q) return true
      return (
        item.quoteText.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        item.articleTitle.toLowerCase().includes(q) ||
        (item.sourceLabel?.toLowerCase().includes(q) ?? false)
      )
    })
  }, [colorFilter, highlights, searchQuery])

  const activeHighlight = useMemo(
    () =>
      filteredHighlights.find((item) => item.id === selectedId) ??
      filteredHighlights[0] ??
      null,
    [filteredHighlights, selectedId],
  )

  const updateHighlightItem = useCallback(
    async (id: string, patch: { color?: HighlightColor; note?: string }) => {
      const updated = await getPlatformAdapter().highlights.update({ id, ...patch })
      if (updated) {
        setHighlights((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
        emitHighlightsChanged()
      }
    },
    [],
  )

  const deleteHighlightItem = useCallback(async (id: string) => {
    const ok = await getPlatformAdapter().highlights.remove(id)
    if (ok) {
      setHighlights((prev) => prev.filter((item) => item.id !== id))
      setReadingHighlight((prev) => (prev?.id === id ? null : prev))
      emitHighlightsChanged()
    }
  }, [])

  return {
    highlights,
    loading,
    colorFilter,
    setColorFilter,
    searchQuery,
    setSearchQuery,
    filteredHighlights,
    selectedId,
    setSelectedId,
    activeHighlight,
    readingHighlight,
    setReadingHighlight,
    updateHighlightItem,
    deleteHighlightItem,
  }
}

export function HighlightsRail({
  state,
}: {
  state: HighlightsWallState
}) {
  return (
    <div className="space-y-2.5">
      <div className="gn-watchlist-search">
        <Search size={13} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden="true" />
        <input
          type="search"
          value={state.searchQuery}
          onChange={(e) => state.setSearchQuery(e.target.value)}
          placeholder="搜索摘录、批注或文章标题"
          aria-label="搜索高亮摘录"
          className="gn-watchlist-search-input"
        />
        {state.searchQuery && (
          <button
            type="button"
            aria-label="清空搜索"
            onClick={() => state.setSearchQuery('')}
            className="gn-icon-btn size-5"
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div className="gn-pill-strip" role="group" aria-label="按高亮颜色筛选">
        {(['all', 'amber', 'pine', 'vermilion'] as const).map((color) => {
          const active = state.colorFilter === color
          return (
            <button
              key={color}
              type="button"
              aria-pressed={active}
              onClick={() => state.setColorFilter(color)}
              className={cn(
                'gn-filter-pill',
                active && 'gn-filter-pill-active',
              )}
            >
              {color !== 'all' && (
                <span
                  aria-hidden="true"
                  className={cn('gn-hl-dot', `gn-hl-dot-${color}`)}
                />
              )}
              <span>{color === 'all' ? '全部' : COLOR_LABELS[color]}</span>
            </button>
          )
        })}
      </div>

      {state.loading && state.highlights.length === 0 ? (
        <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">
          正在载入高亮摘录…
        </p>
      ) : state.filteredHighlights.length === 0 ? (
        <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">
          {state.highlights.length === 0
            ? '暂无高亮摘录。在正文阅读时划选任意句子即可标注。'
            : '当前筛选条件下暂无匹配的摘录。'}
        </p>
      ) : (
        <div className="space-y-1.5">
          {state.filteredHighlights.map((item) => {
            const isActive = state.activeHighlight?.id === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'true' : undefined}
                onClick={() => {
                  state.setSelectedId(item.id)
                  state.setReadingHighlight(null)
                }}
                className={cn(
                  'gn-feed-row gn-hl-rail-card text-left',
                  `gn-hl-rail-card-${item.color}`,
                )}
              >
                <p className="gn-caption line-clamp-2 text-[var(--ink)]">{item.quoteText}</p>
                {item.note && (
                  <p className="gn-meta mt-1 line-clamp-1 text-[var(--ink-muted)]">
                    批注：{item.note}
                  </p>
                )}
                <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
                  {item.articleTitle} · {formatRelativeTimeZh(item.createdAt)}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function HighlightsMainPane({
  state,
  settings,
  webViewSuppressed,
  savedUrlSet,
  onToggleSaveArticle,
  onOpenTranslationSettings,
  onGoRealtime,
  onToast,
  extraActions,
}: {
  state: HighlightsWallState
  settings?: SettingsV1
  webViewSuppressed?: boolean
  savedUrlSet: Set<string>
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  onOpenTranslationSettings?: () => void
  onGoRealtime: () => void
  onToast?: (message: string) => void
  extraActions?: React.ReactNode
}) {
  const [editingNote, setEditingNote] = useState('')
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null)
  const active = state.activeHighlight

  useEffect(() => {
    setEditingNote(active?.note ?? '')
  }, [active?.id, active?.note])

  if (state.readingHighlight) {
    const src = highlightToSourceItem(state.readingHighlight)
    return (
      <ArticleReaderPane
        source={src}
        settings={settings}
        webViewSuppressed={webViewSuppressed}
        onBack={() => {
          state.setReadingHighlight(null)
          setPendingScrollId(null)
        }}
        backLabel="返回高亮摘录"
        isSaved={savedUrlSet.has(src.url)}
        savedUrls={savedUrlSet}
        onToggleSave={(item) => onToggleSaveArticle(item)}
        onOpenTranslationSettings={onOpenTranslationSettings}
        onToast={onToast}
        scrollToHighlightId={pendingScrollId}
        onHighlightScrolled={() => setPendingScrollId(null)}
      />
    )
  }

  if (!active) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div className="max-w-md space-y-3">
          <div className="mx-auto flex size-10 items-center justify-center rounded-full border border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-subtle)]">
            <Highlighter size={18} />
          </div>
          <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
            暂无高亮摘录
          </h1>
          <p className="gn-body text-[var(--ink-muted)]">
            在阅读任意正文时，用鼠标划选段落文字即可选择琥珀、松绿或朱砂三色高亮并记录批注，所有摘录将自动汇集于此且受保留期保护。
          </p>
          <div className="pt-2">
            <EditorialButton variant="primary" size="md" onClick={onGoRealtime}>
              前往实时热点阅读
            </EditorialButton>
          </div>
        </div>
      </div>
    )
  }

  const handleSaveNote = async () => {
    await state.updateHighlightItem(active.id, { note: editingNote })
    onToast?.('已更新摘录批注')
  }

  const handleCopyCitation = async () => {
    const text = formatCitationQuote(
      active.quoteText,
      active.articleTitle,
      active.sourceLabel,
      active.articleUrl,
    )
    try {
      await navigator.clipboard?.writeText(text)
      onToast?.('已复制带出处引文')
    } catch {
      onToast?.('复制失败，请检查剪贴板权限')
    }
  }

  const handleSaveAllDigest = async () => {
    const list = state.filteredHighlights.length > 0 ? state.filteredHighlights : state.highlights
    const built = buildHighlightsDigestMarkdown(list)
    const res = await getPlatformAdapter().vault.saveAsMarkdown({
      title: `高亮摘录汇总-${new Date().toISOString().slice(0, 10)}`,
      markdown: built.markdown,
    })
    if (res.ok) onToast?.(`已导出 ${list.length} 条摘录为 Markdown 笔记`)
    else if (!res.canceled && res.error) onToast?.(res.error)
  }

  const handleWriteAllToVault = async () => {
    if (!settings?.vault.directory) {
      onToast?.('请先在「设置 → 阅读与导出」中绑定本地笔记库文件夹')
      return
    }
    const list = state.filteredHighlights.length > 0 ? state.filteredHighlights : state.highlights
    const dateKey = new Date().toISOString().slice(0, 10)
    const built = buildHighlightsDigestMarkdown(list, { dateKey })
    const res = await getPlatformAdapter().vault.exportMarkdown({
      kind: 'highlights',
      glassnewsId: built.glassnewsId,
      title: `高亮摘录汇总-${dateKey}`,
      markdown: built.markdown,
    })
    if (res.ok) {
      const verb =
        res.action === 'updated'
          ? '已更新'
          : res.action === 'suffixed'
            ? '已另存新稿'
            : '已写入'
      onToast?.(`${verb}本地笔记库：${res.relativePath || res.filePath || ''}`)
    } else if (res.error) {
      onToast?.(res.error)
    }
  }

  return (
    <div className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-10 lg:px-10">
      <div className="mx-auto max-w-[760px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] pb-3">
          <div className="gn-caption flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
            <span className={cn('gn-hl-dot', `gn-hl-dot-${active.color}`)} aria-hidden="true" />
            <span className="font-semibold text-[var(--ink)]">{COLOR_LABELS[active.color]}摘录</span>
            <span>·</span>
            <span>{formatRelativeTimeZh(active.createdAt)}</span>
            {active.sourceLabel && (
              <>
                <span>·</span>
                <span>{active.sourceLabel}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {extraActions}
            <EditorialButton
              variant="primary"
              size="sm"
              icon={<BookOpen size={13} />}
              onClick={() => {
                state.setReadingHighlight(active)
                setPendingScrollId(active.id)
              }}
            >
              定位原文
            </EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<Copy size={13} />}
              onClick={() => void handleCopyCitation()}
            >
              复制引文
            </EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<Download size={13} />}
              onClick={() => void handleSaveAllDigest()}
            >
              导出汇总 .md
            </EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<FolderOutput size={13} />}
              onClick={() => void handleWriteAllToVault()}
            >
              写入笔记库
            </EditorialButton>
            {/^https?:\/\//i.test(active.articleUrl) && (
              <EditorialButton
                variant="ghost"
                size="sm"
                icon={<ExternalLink size={13} />}
                onClick={() => void openExternalUrl(active.articleUrl)}
              >
                原网页
              </EditorialButton>
            )}
            <EditorialButton
              variant="ghost"
              size="sm"
              icon={<Trash2 size={13} />}
              onClick={async () => {
                try {
                  await state.deleteHighlightItem(active.id)
                  onToast?.('已删除该条高亮摘录')
                } catch {
                  onToast?.('无法删除高亮摘录，请重试')
                }
              }}
            >
              删除
            </EditorialButton>
          </div>
        </div>

        <div className="space-y-2">
          <div className="gn-meta text-[var(--ink-subtle)]">来源文章</div>
          <h1 className="font-editorial gn-section-title font-semibold tracking-[-0.02em] text-[var(--ink)]">
            {active.articleTitle}
          </h1>
        </div>

        <blockquote className={cn('gn-hl-quote-card', `gn-hl-quote-card-${active.color}`)}>
          <p className="gn-body leading-relaxed text-[var(--ink)]">{active.quoteText}</p>
        </blockquote>

        <div className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="gn-caption font-semibold text-[var(--ink)]">高亮颜色</span>
            <div className="flex items-center gap-1.5" role="group" aria-label="切换高亮颜色">
              {(['amber', 'pine', 'vermilion'] as const).map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-pressed={active.color === color}
                  onClick={async () => {
                    try {
                      await state.updateHighlightItem(active.id, { color })
                      onToast?.(`已切换为${COLOR_LABELS[color]}高亮`)
                    } catch {
                      onToast?.('无法更改高亮颜色，请重试')
                    }
                  }}
                  className={cn(
                    'gn-filter-pill',
                    active.color === color && 'gn-filter-pill-active',
                  )}
                >
                  <span className={cn('gn-hl-dot', `gn-hl-dot-${color}`)} aria-hidden="true" />
                  <span>{COLOR_LABELS[color]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="gn-hl-wall-note" className="gn-caption block font-semibold text-[var(--ink)]">
              个人批注
            </label>
            <textarea
              id="gn-hl-wall-note"
              rows={4}
              value={editingNote}
              onChange={(e) => setEditingNote(e.target.value)}
              placeholder="补充这段摘录的背景思考、反证或行动项…"
              className="gn-watchlist-note-textarea"
            />
            <div className="flex justify-end">
              <EditorialButton
                variant="secondary"
                size="sm"
                disabled={editingNote.trim() === active.note.trim()}
                onClick={() => void handleSaveNote()}
              >
                保存批注
              </EditorialButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
