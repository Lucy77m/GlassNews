import {showToast as reportHighlightError} from '@/lib/toast-store'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import {
  BookOpen,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  FolderOutput,
  Highlighter,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import type { Platform, SourceItem } from '@/contracts/glassnews'
import type { ArticleHighlight, HighlightColor } from '@/contracts/r8'
import { HIGHLIGHT_CATEGORIES, type HighlightCategory } from '@/contracts/r23'
import { buildHighlightsDigestMarkdown } from '@/lib/export-markdown'
import { buildHighlightsJsonExport, normalizeHighlightCategory } from '@/lib/highlight-export'
import { formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { formatCitationQuote } from '@/lib/highlight-anchor'
import {
  emitHighlightsChanged,
  subscribeHighlightsChanged,
} from '@/lib/use-article-highlights'
import { cn } from '@/lib/utils'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

export type HighlightColorFilter = 'all' | HighlightColor
export type HighlightCategoryFilter = 'all' | HighlightCategory

const COLOR_LABELS: Record<HighlightColor, string> = {
  get amber() { return tr('common.amber') },
  get pine() { return tr('common.pineGreen') },
  get vermilion() { return tr('common.cinnabar') },
}

const CATEGORY_LABELS: Record<HighlightCategory, string> = {
  get fact() { return tr('r23.highlight.category.fact') },
  get insight() { return tr('r23.highlight.category.insight') },
  get quote() { return tr('r23.highlight.category.quote') },
  get verify() { return tr('r23.highlight.category.verify') },
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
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
  categoryFilter: HighlightCategoryFilter
  setCategoryFilter: (category: HighlightCategoryFilter) => void
  searchQuery: string
  setSearchQuery: (q: string) => void
  filteredHighlights: ArticleHighlight[]
  selectedId: string
  setSelectedId: (id: string) => void
  activeHighlight: ArticleHighlight | null
  readingHighlight: ArticleHighlight | null
  setReadingHighlight: (hl: ArticleHighlight | null) => void
  updateHighlightItem: (
    id: string,
    patch: { color?: HighlightColor; note?: string; category?: HighlightCategory },
  ) => Promise<void>
  deleteHighlightItem: (id: string) => Promise<void>
}

export function useHighlightsWallState(enabled: boolean,initial?:ArticleHighlight): HighlightsWallState {
  const { t } = useI18n()
  const [highlights, setHighlights] = useState<ArticleHighlight[]>([])
  const [loading, setLoading] = useState(false)
  const [colorFilter, setColorFilter] = useState<HighlightColorFilter>('all')
  const [categoryFilter, setCategoryFilter] = useState<HighlightCategoryFilter>('all')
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
      reportHighlightError(t('watchlist.failedToReadCommentsPlease'))
    } finally {
      setLoading(false)
    }
  }, [initial, t])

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
      if (categoryFilter !== 'all' && normalizeHighlightCategory(item.category) !== categoryFilter) return false
      if (!q) return true
      return (
        item.quoteText.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        item.articleTitle.toLowerCase().includes(q) ||
        (item.sourceLabel?.toLowerCase().includes(q) ?? false)
      )
    })
  }, [categoryFilter, colorFilter, highlights, searchQuery])

  const activeHighlight = useMemo(
    () =>
      filteredHighlights.find((item) => item.id === selectedId) ??
      filteredHighlights[0] ??
      null,
    [filteredHighlights, selectedId],
  )

  const updateHighlightItem = useCallback(
    async (id: string, patch: { color?: HighlightColor; note?: string; category?: HighlightCategory }) => {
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
    categoryFilter,
    setCategoryFilter,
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
  const { t } = useI18n()
  return (
    <div className="space-y-2.5">
      <div className="gn-watchlist-search">
        <Search size={13} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden="true" />
        <input
          type="search"
          value={state.searchQuery}
          onChange={(e) => state.setSearchQuery(e.target.value)}
          placeholder={t('watchlist.searchExcerptsAnnotationsOrArticle')}
          aria-label={t('watchlist.searchHighlightedExcerpts')}
          className="gn-watchlist-search-input"
        />
        {state.searchQuery && (
          <button
            type="button"
            aria-label={t('watchlist.clearSearch')}
            onClick={() => state.setSearchQuery('')}
            className="gn-icon-btn size-5"
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div className="gn-pill-strip" role="group" aria-label={t('watchlist.filterByHighlightColor')}>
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
              <span>{color === 'all' ? t('common.all') : COLOR_LABELS[color]}</span>
            </button>
          )
        })}
      </div>

      <div className="gn-pill-strip" role="group" aria-label={t('r23.highlight.filterByCategory')}>
        {(['all', ...HIGHLIGHT_CATEGORIES] as const).map((category) => {
          const active = state.categoryFilter === category
          return (
            <button
              key={category}
              type="button"
              aria-pressed={active}
              onClick={() => state.setCategoryFilter(category)}
              className={cn('gn-filter-pill', active && 'gn-filter-pill-active')}
            >
              <span>{category === 'all' ? t('common.all') : CATEGORY_LABELS[category]}</span>
            </button>
          )
        })}
      </div>

      {state.loading && state.highlights.length === 0 ? (
        <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">{t('watchlist.loadingHighlightedExcerpts')}</p>
      ) : state.filteredHighlights.length === 0 ? (
        <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">
          {state.highlights.length === 0
            ? t('watchlist.thereAreNoHighlightedExcerpts')
            : t('watchlist.thereAreCurrentlyNoMatching')}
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
                  <p className="gn-meta mt-1 line-clamp-1 text-[var(--ink-muted)]">{t('watchlist.annotation')}{item.note}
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
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null)
  const active = state.activeHighlight

  const [noteDraft, setNoteDraft] = useState<{ id: string; original: string; text: string } | null>(null)
  if (noteDraft && (noteDraft.id !== active?.id || noteDraft.original !== active.note)) {
    setNoteDraft(null)
  }
  const editingNote = noteDraft?.text ?? active?.note ?? ''
  const setEditingNote = (text: string) => {
    if (active) setNoteDraft({ id: active.id, original: active.note, text })
  }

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
        backLabel={t('watchlist.returnToHighlightedExcerpt')}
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
          <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('watchlist.noHighlightedExcerptsYet')}</h1>
          <p className="gn-body text-[var(--ink-muted)]">{t('watchlist.whenReadingAnyTextUse')}</p>
          <div className="pt-2">
            <EditorialButton variant="primary" size="md" onClick={onGoRealtime}>{t('watchlist.goToRealTimeHot')}</EditorialButton>
          </div>
        </div>
      </div>
    )
  }

  const handleSaveNote = async () => {
    await state.updateHighlightItem(active.id, { note: editingNote })
    onToast?.(t('watchlist.excerptCommentsUpdated'))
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
      onToast?.(t('common.copiedWithSourceCitation'))
    } catch {
      onToast?.(t('modals.copyFailedPleaseCheckClipboard'))
    }
  }

  const handleSaveAllDigest = async () => {
    const list = state.filteredHighlights
    if (list.length === 0) {
      onToast?.(t('r23.highlight.nothingToExport'))
      return
    }
    const built = buildHighlightsDigestMarkdown(list)
    const res = await getPlatformAdapter().vault.saveAsMarkdown({
      title: t('watchlist.summaryOfHighlightedExcerpts', { v0: new Date().toISOString().slice(0, 10) }),
      markdown: built.markdown,
    })
    if (res.ok) onToast?.(t('watchlist.exportedExcerptsAsMarkdownNotes', { length: list.length }))
    else if (!res.canceled && res.error) onToast?.(res.error)
  }

  const handleExportJson = () => {
    const list = state.filteredHighlights
    if (list.length === 0) {
      onToast?.(t('r23.highlight.nothingToExport'))
      return
    }
    try {
      const json = buildHighlightsJsonExport(list)
      downloadTextFile(
        `glassnews-highlights-${new Date().toISOString().slice(0, 10)}.json`,
        json,
        'application/json;charset=utf-8',
      )
      onToast?.(t('r23.highlight.jsonSaved'))
    } catch {
      onToast?.(t('r23.export.cleanFailed'))
    }
  }

  const handleWriteAllToVault = async () => {
    if (!settings?.vault.directory) {
      onToast?.(t('modals.pleaseFirstBindTheLocal'))
      return
    }
    const list = state.filteredHighlights
    if (list.length === 0) {
      onToast?.(t('r23.highlight.nothingToExport'))
      return
    }
    const dateKey = new Date().toISOString().slice(0, 10)
    const built = buildHighlightsDigestMarkdown(list, { dateKey })
    const res = await getPlatformAdapter().vault.exportMarkdown({
      kind: 'highlights',
      glassnewsId: built.glassnewsId,
      title: t('watchlist.summaryOfHighlightedExcerpts2', { dateKey }),
      markdown: built.markdown,
    })
    if (res.ok) {
      const verb =
        res.action === 'updated'
          ? t('modals.updated')
          : res.action === 'suffixed'
            ? t('modals.newArticleSavedAs')
            : t('modals.hasBeenWritten')
      onToast?.(t('modals.localNoteLibrary', { verb, v1: res.relativePath || res.filePath || '' }))
    } else if (res.error) {
      onToast?.(res.error)
    }
  }

  return (
    renderHighlightsList({ scrollRef, active, t, extraActions, state, setPendingScrollId, handleCopyCitation, handleSaveAllDigest, handleExportJson, handleWriteAllToVault, onToast, editingNote, setEditingNote, handleSaveNote })
  )
}

function renderHighlightsList({
  scrollRef,
  active,
  t,
  extraActions,
  state,
  setPendingScrollId,
  handleCopyCitation,
  handleSaveAllDigest,
  handleExportJson,
  handleWriteAllToVault,
  onToast,
  editingNote,
  setEditingNote,
  handleSaveNote,
}: {
  scrollRef: React.RefObject<HTMLDivElement | null>
  active: ArticleHighlight
  t: ReturnType<typeof useI18n>['t']
  extraActions: React.ReactNode
  state: HighlightsWallState
  setPendingScrollId: React.Dispatch<React.SetStateAction<string | null>>
  handleCopyCitation: () => Promise<void>
  handleSaveAllDigest: () => Promise<void>
  handleExportJson: () => void
  handleWriteAllToVault: () => Promise<void>
  onToast: ((message: string) => void) | undefined
  editingNote: string
  setEditingNote: (text: string) => void
  handleSaveNote: () => Promise<void>
}) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scrollRef} className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-10 lg:px-10">
      <div className="mx-auto max-w-[760px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] pb-3">
          <div className="gn-caption flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
            <span className={cn('gn-hl-dot', `gn-hl-dot-${active.color}`)} aria-hidden="true" />
            <span className="font-semibold text-[var(--ink)]">{COLOR_LABELS[active.color]}{t('modals.extract')}</span>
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
            <AddToDossierButton
              itemKind="highlight"
              entityId={active.id}
              title={active.articleTitle}
              url={active.articleUrl}
              excerpt={active.quoteText}
              compact
            />
            <EditorialButton
              variant="primary"
              size="sm"
              icon={<BookOpen size={13} />}
              onClick={() => {
                state.setReadingHighlight(active)
                setPendingScrollId(active.id)
              }}
            >{t('watchlist.locateTheOriginalText')}</EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<Copy size={13} />}
              onClick={() => void handleCopyCitation()}
            >{t('common.copyCitation')}</EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<Download size={13} />}
              onClick={() => void handleSaveAllDigest()}
            >{t('watchlist.exportSummaryMd')}</EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<FileJson size={13} />}
              onClick={handleExportJson}
            >{t('r23.highlight.exportJson')}</EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<FolderOutput size={13} />}
              onClick={() => void handleWriteAllToVault()}
            >{t('modals.writeToNoteLibrary')}</EditorialButton>
            {/^https?:\/\//i.test(active.articleUrl) && (
              <EditorialButton
                variant="ghost"
                size="sm"
                icon={<ExternalLink size={13} />}
                onClick={() => void openExternalUrl(active.articleUrl)}
              >{t('watchlist.originalWebPage')}</EditorialButton>
            )}
            <EditorialButton
              variant="ghost"
              size="sm"
              icon={<Trash2 size={13} />}
              onClick={async () => {
                try {
                  await state.deleteHighlightItem(active.id)
                  onToast?.(t('watchlist.theHighlightedExcerptHasBeen'))
                } catch {
                  onToast?.(t('watchlist.unableToDeleteHighlightedExcerpt'))
                }
              }}
            >{t('settings.delete')}</EditorialButton>
          </div>
        </div>

        <div className="space-y-2">
          <div className="gn-meta text-[var(--ink-subtle)]">{t('watchlist.sourceArticle')}</div>
          <h1 className="font-editorial gn-section-title font-semibold tracking-[-0.02em] text-[var(--ink)]">
            {active.articleTitle}
          </h1>
        </div>

        <blockquote className={cn('gn-hl-quote-card', `gn-hl-quote-card-${active.color}`)}>
          <p className="gn-body leading-relaxed text-[var(--ink)]">{active.quoteText}</p>
        </blockquote>

        <div className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="gn-caption font-semibold text-[var(--ink)]">{t('watchlist.highlightColor')}</span>
            <div className="flex items-center gap-1.5" role="group" aria-label={t('watchlist.switchHighlightColor')}>
              {(['amber', 'pine', 'vermilion'] as const).map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-pressed={active.color === color}
                  onClick={async () => {
                    try {
                      await state.updateHighlightItem(active.id, { color })
                      onToast?.(t('watchlist.switchedToHighlighting', { color: COLOR_LABELS[color] }))
                    } catch {
                      onToast?.(t('watchlist.unableToChangeHighlightColor'))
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

          <div className="space-y-2 border-t border-[var(--rule)] pt-3">
            <span className="gn-caption block font-semibold text-[var(--ink)]">{t('r23.highlight.categoryAria')}</span>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('r23.highlight.categoryAria')}>
              {HIGHLIGHT_CATEGORIES.map((category) => {
                const activeCategory = normalizeHighlightCategory(active.category)
                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={activeCategory === category}
                    onClick={async () => {
                      try {
                        await state.updateHighlightItem(active.id, { category })
                        onToast?.(t('r23.highlight.categoryUpdated'))
                      } catch {
                        onToast?.(t('r23.export.cleanFailed'))
                      }
                    }}
                    className={cn('gn-filter-pill', activeCategory === category && 'gn-filter-pill-active')}
                  >
                    <span>{CATEGORY_LABELS[category]}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="gn-hl-wall-note" className="gn-caption block font-semibold text-[var(--ink)]">{t('watchlist.personalComments')}</label>
            <textarea
              id="gn-hl-wall-note"
              rows={4}
              value={editingNote}
              onChange={(e) => setEditingNote(e.target.value)}
              placeholder={t('watchlist.supplementThisExcerptWithBackground')}
              className="gn-watchlist-note-textarea"
            />
            <div className="flex justify-end">
              <EditorialButton
                variant="secondary"
                size="sm"
                disabled={editingNote.trim() === active.note.trim()}
                onClick={() => void handleSaveNote()}
              >{t('common.saveComments')}</EditorialButton>
            </div>
          </div>
        </div>
      </div>
    </div>
    <ScrollToTopButton scrollRef={scrollRef} resetKey={active.id} />
    </div>
  )
}
